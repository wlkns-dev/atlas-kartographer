/**
 * @module tools/project/project
 * A project directory on disk (ADR-0009): `atlas.project.json`, one file per
 * map, assets. All writes go through operations (ADR-0007), are canonical,
 * atomic per file, guarded against external changes and journaled.
 * @since 0.4.0
 */

import { readFile, readdir, rm, stat } from "node:fs/promises";
import { basename } from "node:path";
import {
  AtlasError,
  applyOperations,
  collectAssetPaths,
  computeRevision,
  createBundle,
  hasErrors,
  isAtlasError,
  mediaTypeOf,
  readDocument,
  serializeDocument,
  silentLogger,
  validateProject,
  type ApplyOptions,
  type Diagnostic,
  type Logger,
  type MapDefinition,
  type Operation,
  type OperationResult,
  type ProjectDefinition,
  type ProjectState,
} from "atlas-kartographer";
import { hashFile, sha256, writeFileAtomic } from "./files.js";
import { identifyImage, inspectSvg, type ImageFormat } from "./images.js";
import { appendJournal, JOURNAL_PATH, type JournalEntry } from "./journal.js";
import { checkRelativePath, createSandbox, type ProjectSandbox } from "./sandbox.js";

export const PROJECT_FILE = "atlas.project.json";
/** Image types that may be imported as assets (MCP contract). */
export const IMPORTABLE_ASSET_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "svg"] as const;
export const DEFAULT_MAX_ASSET_BYTES = 50 * 1024 * 1024;

export interface ProjectOptions {
  readonly logger?: Logger;
  /** Clock for journal entries. Default: system time. */
  readonly clock?: () => Date;
  /** Refuse every write (operations, imports, exports). */
  readonly readOnly?: boolean;
  /** Write `.atlas/journal.jsonl`. Default true. */
  readonly journal?: boolean;
}

export interface ApplyToProjectOptions extends ApplyOptions {
  /** Recorded in the journal, e.g. "cli:object create". Default "api". */
  readonly tool?: string;
}

export type ProjectApplyResult = OperationResult & {
  /** Project-relative files written or removed (empty for dry runs and failures). */
  readonly files: readonly string[];
};

export interface ImportAssetOptions {
  /** Source file. Project-relative unless `allowExternal` is set. */
  readonly from: string;
  /** Target under `assets/`. Default `assets/<file name of from>`. */
  readonly to?: string;
  /** Allow `from` outside the project (CLI only, never MCP). Absolute or relative to the working directory. */
  readonly allowExternal?: boolean;
  readonly overwrite?: boolean;
  readonly maxBytes?: number;
  readonly dryRun?: boolean;
  readonly tool?: string;
}

export interface ImportedAsset {
  readonly path: string;
  readonly mediaType: string;
  readonly format: ImageFormat;
  readonly bytes: number;
  readonly sha256: string;
  readonly width?: number;
  readonly height?: number;
  /** False if `from` already was the target or for dry runs. */
  readonly copied: boolean;
  /** E.g. external references found in an SVG. */
  readonly warnings: readonly string[];
}

export interface ExportOptions {
  /** Target under `exports/`, e.g. `exports/game.bundle.json`. */
  readonly file: string;
  /** Embed referenced assets as data URIs. */
  readonly embedAssets?: boolean;
  readonly overwrite?: boolean;
  readonly dryRun?: boolean;
  readonly tool?: string;
}

export interface ExportResult {
  readonly file: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly written: boolean;
}

export interface ProjectDirectory {
  readonly root: string;
  readonly sandbox: ProjectSandbox;
  readonly readOnly: boolean;
  state(): ProjectState;
  revision(): string;
  /** Validation findings of the current state (assets checked on disk). */
  diagnostics(): readonly Diagnostic[];
  /** Project-relative files that changed on disk since the last load or write. */
  externalChanges(): Promise<string[]>;
  /** Reloads from disk; on failure the previous state stays. */
  reload(): Promise<readonly Diagnostic[]>;
  /** Applies operations and writes the changed files (unless dryRun). */
  apply(ops: readonly Operation[], options?: ApplyToProjectOptions): Promise<ProjectApplyResult>;
  importAsset(options: ImportAssetOptions): Promise<ImportedAsset>;
  exportBundle(options: ExportOptions): Promise<ExportResult>;
}

export type OpenProjectResult =
  | { readonly ok: true; readonly project: ProjectDirectory; readonly diagnostics: readonly Diagnostic[] }
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };

// ---------------------------------------------------------------------------
// helpers

const extensionOf = (path: string) => /\.([A-Za-z0-9]+)$/.exec(path)?.[1]?.toLowerCase() ?? "";

const FORMAT_BY_EXTENSION: Readonly<Record<string, ImageFormat>> = {
  png: "png",
  jpg: "jpeg",
  jpeg: "jpeg",
  webp: "webp",
  svg: "svg",
};

const readOnlyError = () =>
  new AtlasError("ATLAS_ARGUMENT_INVALID", "The project is opened read-only", {
    hint: "Open it without readOnly to write.",
  });

const wouldOverwrite = (file: string) =>
  new AtlasError("ATLAS_WRITE_WOULD_OVERWRITE", `'${file}' already exists`, {
    details: { file },
    hint: "Pass overwrite: true (CLI: --yes) or choose another file name.",
  });

const conflict = (files: string[]) =>
  new AtlasError("ATLAS_REVISION_CONFLICT", `Project files changed on disk: ${files.join(", ")}`, {
    details: { files },
    hint: "Reload the project and repeat the change.",
  });

async function readText(sandbox: ProjectSandbox, rel: string): Promise<{ text: string; hash: string } | undefined> {
  try {
    const buf = await readFile(await sandbox.resolve(rel));
    return { text: buf.toString("utf8"), hash: sha256(buf) };
  } catch (e) {
    if (isAtlasError(e)) throw e;
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw e;
  }
}

interface Loaded {
  state: ProjectState;
  /** Project-relative file → hash of the bytes on disk. */
  hashes: Map<string, string>;
  /** Project-relative file → canonical text of the loaded or written document (unchanged files are not rewritten). */
  texts: Map<string, string>;
  diagnostics: Diagnostic[];
}

/** Map files by id, from the project's map references. */
const mapFiles = (project: ProjectDefinition) => new Map(project.maps.map((m) => [m.id, m.file]));

async function assetCheck(sandbox: ProjectSandbox, state: ProjectState): Promise<(path: string) => boolean> {
  const present = new Set<string>();
  for (const path of collectAssetPaths(state)) {
    try {
      await stat(await sandbox.resolve(path));
      present.add(path);
    } catch {
      // Missing or outside the project: reported as ATLAS_ASSET_MISSING by the validator.
    }
  }
  return (p) => present.has(p);
}

async function load(
  sandbox: ProjectSandbox,
): Promise<{ ok: true; loaded: Loaded } | { ok: false; diagnostics: Diagnostic[] }> {
  const diagnostics: Diagnostic[] = [];
  const hashes = new Map<string, string>();
  const texts = new Map<string, string>();
  const projectFile = await readText(sandbox, PROJECT_FILE);
  if (!projectFile) {
    return {
      ok: false,
      diagnostics: [
        {
          severity: "error",
          code: "ATLAS_ARGUMENT_INVALID",
          message: `No ${PROJECT_FILE} in ${sandbox.root}`,
          path: "",
          file: PROJECT_FILE,
          hint: "Create a project first (createProject / atlas project init).",
        },
      ],
    };
  }
  const project = readDocument("project", projectFile.text, { file: PROJECT_FILE });
  if (!project.ok) return { ok: false, diagnostics: [...project.diagnostics] };
  hashes.set(PROJECT_FILE, projectFile.hash);
  texts.set(PROJECT_FILE, serializeDocument("project", project.value));
  const maps: MapDefinition[] = [];
  for (const ref of project.value.maps) {
    let file: { text: string; hash: string } | undefined;
    try {
      file = await readText(sandbox, ref.file);
    } catch (e) {
      if (!isAtlasError(e)) throw e;
      diagnostics.push({ severity: "error", code: e.code, message: e.message, path: "", file: ref.file, map: ref.id });
      continue;
    }
    if (!file) {
      diagnostics.push({
        severity: "error",
        code: "ATLAS_MAP_UNKNOWN",
        message: `Map file '${ref.file}' of map '${ref.id}' does not exist`,
        path: "",
        file: ref.file,
        map: ref.id,
      });
      continue;
    }
    const map = readDocument("map", file.text, { file: ref.file });
    if (!map.ok) {
      diagnostics.push(...map.diagnostics);
      continue;
    }
    hashes.set(ref.file, file.hash);
    texts.set(ref.file, serializeDocument("map", map.value));
    maps.push(map.value);
  }
  if (hasErrors(diagnostics)) return { ok: false, diagnostics };
  const state: ProjectState = { project: project.value, maps };
  diagnostics.push(...validateProject(state, { assetExists: await assetCheck(sandbox, state) }));
  return { ok: true, loaded: { state, hashes, texts, diagnostics } };
}

// ---------------------------------------------------------------------------
// public API

/** Opens a project directory. Structural errors fail; semantic findings come as diagnostics. */
export async function openProject(rootDir: string, options: ProjectOptions = {}): Promise<OpenProjectResult> {
  const sandbox = await createSandbox(rootDir);
  const first = await load(sandbox);
  if (!first.ok) return { ok: false, diagnostics: first.diagnostics };
  const log = options.logger ?? silentLogger;
  const clock = options.clock ?? (() => new Date());
  const readOnly = options.readOnly === true;
  const journalOn = options.journal !== false;
  let current = first.loaded;
  let revision = computeRevision(current.state);
  // Serializes writes of this instance.
  let queue: Promise<unknown> = Promise.resolve();
  const exclusive = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = queue.then(fn, fn);
    queue = run.catch(() => undefined);
    return run;
  };

  const journal = async (entry: Omit<JournalEntry, "time">) => {
    if (!journalOn) return;
    await appendJournal(await sandbox.resolve(JOURNAL_PATH), { time: clock().toISOString(), ...entry });
  };

  const externalChanges = async (files: Iterable<string> = current.hashes.keys()): Promise<string[]> => {
    const changed: string[] = [];
    for (const rel of files) {
      const onDisk = await hashFile(await sandbox.resolve(rel));
      if (onDisk !== (current.hashes.get(rel) ?? null)) changed.push(rel);
    }
    return changed.sort();
  };

  const writeState = async (next: ProjectState): Promise<string[]> => {
    const wanted = new Map<string, string>();
    const files = mapFiles(next.project);
    for (const map of next.maps) wanted.set(files.get(map.id)!, serializeDocument("map", map));
    wanted.set(PROJECT_FILE, serializeDocument("project", next.project));
    const writes = [...wanted].filter(([rel, text]) => current.texts.get(rel) !== text);
    const removals = [...current.hashes.keys()].filter((rel) => !wanted.has(rel));
    const touched = [...writes.map(([rel]) => rel), ...removals];
    const changed = await externalChanges(touched);
    if (changed.length) throw conflict(changed);
    // Maps first, the project file (which references them) last.
    writes.sort(([a], [b]) => (a === PROJECT_FILE ? 1 : b === PROJECT_FILE ? -1 : a < b ? -1 : 1));
    for (const [rel, text] of writes) {
      await writeFileAtomic(await sandbox.resolve(rel), text);
      current.hashes.set(rel, sha256(text));
      current.texts.set(rel, text);
    }
    for (const rel of removals) {
      await rm(await sandbox.resolve(rel), { force: true });
      current.hashes.delete(rel);
      current.texts.delete(rel);
    }
    return touched.sort();
  };

  const dir: ProjectDirectory = {
    root: sandbox.root,
    sandbox,
    readOnly,
    state: () => current.state,
    revision: () => revision,
    diagnostics: () => current.diagnostics,
    externalChanges: () => externalChanges(),
    reload: () =>
      exclusive(async () => {
        const next = await load(sandbox);
        if (!next.ok) return next.diagnostics;
        current = next.loaded;
        revision = computeRevision(current.state);
        return current.diagnostics;
      }),
    apply: (ops, options = {}) =>
      exclusive(async () => {
        const dryRun = options.dryRun === true;
        if (!dryRun && readOnly) throw readOnlyError();
        const result = applyOperations(current.state, ops, options);
        if (!result.ok || dryRun || result.revision === result.previousRevision) return { ...result, files: [] };
        const files = await writeState(result.state);
        const assetExists = await assetCheck(sandbox, result.state);
        current = { ...current, state: result.state, diagnostics: validateProject(result.state, { assetExists }) };
        revision = result.revision;
        await journal({
          tool: options.tool ?? "api",
          action: "operations",
          operations: ops,
          revisionBefore: result.previousRevision,
          revisionAfter: result.revision,
          files,
        });
        log.info("project written", { revision, files });
        return { ...result, files };
      }),
    importAsset: (o) => exclusive(() => importAsset(o)),
    exportBundle: (o) => exclusive(() => exportBundle(o)),
  };

  async function importAsset(o: ImportAssetOptions): Promise<ImportedAsset> {
    if (!o || typeof o.from !== "string") throw new AtlasError("ATLAS_ARGUMENT_INVALID", "importAsset needs 'from'");
    if (!o.dryRun && readOnly) throw readOnlyError();
    const maxBytes = o.maxBytes ?? DEFAULT_MAX_ASSET_BYTES;
    const source = o.allowExternal ? o.from : await sandbox.resolve(o.from);
    const to = checkRelativePath(o.to ?? `assets/${basename(o.from.replace(/\\/g, "/"))}`);
    if (!to.startsWith("assets/")) {
      throw new AtlasError("ATLAS_ASSET_PATH_INVALID", `Assets must be stored under 'assets/', not '${to}'`, {
        details: { to },
      });
    }
    const ext = extensionOf(to);
    if (!(IMPORTABLE_ASSET_EXTENSIONS as readonly string[]).includes(ext)) {
      throw new AtlasError("ATLAS_ASSET_PATH_INVALID", `Unsupported asset type '.${ext}'`, {
        details: { to },
        hint: `Allowed: ${IMPORTABLE_ASSET_EXTENSIONS.join(", ")}.`,
      });
    }
    let size: number;
    try {
      const s = await stat(source);
      if (!s.isFile()) throw new Error("not a file");
      size = s.size;
    } catch {
      throw new AtlasError("ATLAS_ASSET_MISSING", `Source '${o.from}' does not exist or is not a file`, {
        details: { from: o.from },
      });
    }
    if (size > maxBytes) {
      throw new AtlasError("ATLAS_ARGUMENT_INVALID", `Asset is too large (${size} bytes, limit ${maxBytes})`, {
        details: { bytes: size, maxBytes },
      });
    }
    const bytes = new Uint8Array(await readFile(source));
    const info = identifyImage(bytes);
    if (!info || info.format !== FORMAT_BY_EXTENSION[ext]) {
      throw new AtlasError(
        "ATLAS_ASSET_PATH_INVALID",
        `Content of '${o.from}' is ${info ? info.format.toUpperCase() : "no supported image"}, not '.${ext}'`,
        { details: { from: o.from, detected: info?.format ?? null } },
      );
    }
    const warnings: string[] = [];
    if (info.format === "svg") {
      const findings = inspectSvg(new TextDecoder().decode(bytes));
      if (findings.active.length) {
        throw new AtlasError("ATLAS_ASSET_PATH_INVALID", `SVG contains active content: ${findings.active.join(", ")}`, {
          details: { from: o.from, active: findings.active },
          hint: "Remove scripts, event handlers and foreignObject from the SVG.",
        });
      }
      for (const ref of findings.external) warnings.push(`external reference ignored when rendered: ${ref}`);
    }
    const target = await sandbox.resolve(to);
    const same = !o.allowExternal && checkRelativePath(o.from) === to;
    const hash = sha256(bytes);
    let copied = false;
    if (!same && !o.dryRun) {
      const existing = await hashFile(target);
      if (existing !== null && existing !== hash && !o.overwrite) throw wouldOverwrite(to);
      if (existing !== hash) {
        await writeFileAtomic(target, bytes);
        copied = true;
        await journal({ tool: o.tool ?? "api", action: "asset.import", files: [to] });
      }
    } else if (!same && o.dryRun && !o.overwrite) {
      const existing = await hashFile(target);
      if (existing !== null && existing !== hash) throw wouldOverwrite(to);
    }
    if (copied) {
      current = {
        ...current,
        diagnostics: validateProject(current.state, { assetExists: await assetCheck(sandbox, current.state) }),
      };
    }
    return {
      path: to,
      mediaType: mediaTypeOf(to),
      format: info.format,
      bytes: bytes.length,
      sha256: hash,
      ...(info.width !== undefined ? { width: info.width } : {}),
      ...(info.height !== undefined ? { height: info.height } : {}),
      copied,
      warnings,
    };
  }

  async function exportBundle(o: ExportOptions): Promise<ExportResult> {
    if (!o || typeof o.file !== "string") throw new AtlasError("ATLAS_ARGUMENT_INVALID", "exportBundle needs 'file'");
    if (!o.dryRun && readOnly) throw readOnlyError();
    const file = checkRelativePath(o.file);
    if (!file.startsWith("exports/") || !file.endsWith(".json")) {
      throw new AtlasError(
        "ATLAS_PATH_OUTSIDE_PROJECT",
        `Exports are written to 'exports/*.json' only, not '${file}'`,
        {
          details: { file },
        },
      );
    }
    const state = current.state;
    let embedAssets: ((p: string) => Uint8Array | undefined) | undefined;
    if (o.embedAssets) {
      const bytes = new Map<string, Uint8Array>();
      for (const p of collectAssetPaths(state)) {
        try {
          bytes.set(p, new Uint8Array(await readFile(await sandbox.resolve(p))));
        } catch {
          // createBundle reports every missing asset at once.
        }
      }
      embedAssets = (p) => bytes.get(p);
    }
    const text = serializeDocument("bundle", createBundle(state, embedAssets ? { embedAssets } : {}));
    const target = await sandbox.resolve(file);
    const hash = sha256(text);
    const existing = await hashFile(target);
    if (existing !== null && existing !== hash && !o.overwrite) throw wouldOverwrite(file);
    const written = !o.dryRun && existing !== hash;
    if (written) {
      await writeFileAtomic(target, text);
      await journal({ tool: o.tool ?? "api", action: "export", revisionAfter: revision, files: [file] });
    }
    return { file, bytes: Buffer.byteLength(text), sha256: hash, written };
  }

  return { ok: true, project: dir, diagnostics: current.diagnostics };
}

export interface CreateProjectOptions {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly clock?: () => Date;
  readonly journal?: boolean;
}

/**
 * Creates `atlas.project.json` (no maps) in an empty directory. Hidden
 * entries such as `.git` are tolerated. Throws ATLAS_WRITE_WOULD_OVERWRITE
 * if the directory already has content.
 */
export async function createProject(rootDir: string, options: CreateProjectOptions): Promise<string> {
  const sandbox = await createSandbox(rootDir);
  const visible = (await readdir(sandbox.root)).filter((n) => !n.startsWith("."));
  if (visible.length) {
    throw new AtlasError("ATLAS_WRITE_WOULD_OVERWRITE", `Directory '${rootDir}' is not empty`, {
      details: { entries: visible.slice(0, 10) },
      hint: "Create the project in an empty directory.",
    });
  }
  const project: ProjectDefinition = {
    schemaVersion: 1,
    id: options.id,
    name: options.name,
    ...(options.description !== undefined ? { description: options.description } : {}),
    maps: [],
  };
  const text = serializeDocument("project", project);
  const read = readDocument("project", text);
  if (!read.ok) {
    throw new AtlasError("ATLAS_VALIDATION_FAILED", `Invalid project: ${read.diagnostics[0]!.message}`, {
      details: { diagnostics: read.diagnostics },
    });
  }
  await writeFileAtomic(await sandbox.resolve(PROJECT_FILE), text);
  if (options.journal !== false) {
    const time = (options.clock ?? (() => new Date()))().toISOString();
    await appendJournal(await sandbox.resolve(JOURNAL_PATH), {
      time,
      tool: "api",
      action: "project.create",
      revisionAfter: computeRevision({ project, maps: [] }),
      files: [PROJECT_FILE],
    });
  }
  return sandbox.root;
}
