/**
 * @module editor/project/snapshot
 * Loading and saving projects in the browser. Mirrors openProject/apply of
 * atlas-kartographer-tools: canonical files, only changed files written,
 * map files before the project file, conflict check against the files as
 * loaded (ATLAS_REVISION_CONFLICT).
 * @since 0.5.0
 */

import {
  AtlasError,
  collectAssetPaths,
  createBundle,
  fromDataUri,
  hasErrors,
  readBundle,
  readDocument,
  serializeDocument,
  validateProject,
  type Diagnostic,
  type DiagnosticCode,
  type MapDefinition,
  type ProjectDefinition,
  type ProjectState,
} from "atlas-kartographer";
import type { ProjectSource } from "./source.js";

export const PROJECT_FILE = "atlas.project.json";

/** A project as loaded or last saved. */
export interface ProjectSnapshot {
  readonly state: ProjectState;
  /** Canonical text per file at load/save: the baseline for "changed". */
  readonly canonical: ReadonlyMap<string, string>;
  /** File text as found on disk at load/save, for conflict detection. */
  readonly raw: ReadonlyMap<string, string>;
  /** Asset bytes by project-relative path (missing assets are absent). */
  readonly assets: ReadonlyMap<string, Uint8Array>;
  readonly diagnostics: readonly Diagnostic[];
}

export type LoadResult =
  | { readonly ok: true; readonly snapshot: ProjectSnapshot }
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };

const fileError = (code: DiagnosticCode, message: string, file: string, map?: string): Diagnostic => ({
  severity: "error",
  code,
  message,
  path: "",
  file,
  ...(map !== undefined ? { map } : {}),
});

/** Canonical text of every project file of a state. */
export function projectFiles(state: ProjectState): Map<string, string> {
  const files = new Map<string, string>();
  const byId = new Map(state.project.maps.map((m) => [m.id, m.file]));
  for (const map of state.maps) {
    const file = byId.get(map.id);
    if (file !== undefined) files.set(file, serializeDocument("map", map));
  }
  files.set(PROJECT_FILE, serializeDocument("project", state.project));
  return files;
}

export const validateWithAssets = (state: ProjectState, assets: ReadonlyMap<string, Uint8Array>): Diagnostic[] =>
  validateProject(state, { assetExists: (p) => assets.has(p) });

/** Loads a project directory. Structural errors fail; semantic findings come as diagnostics. */
export async function loadFromSource(source: ProjectSource): Promise<LoadResult> {
  const projectText = await source.readText(PROJECT_FILE);
  if (projectText === undefined) {
    return {
      ok: false,
      diagnostics: [fileError("ATLAS_ARGUMENT_INVALID", `No ${PROJECT_FILE} in '${source.name}'`, PROJECT_FILE)],
    };
  }
  const project = readDocument("project", projectText, { file: PROJECT_FILE });
  if (!project.ok) return { ok: false, diagnostics: project.diagnostics };
  const raw = new Map([[PROJECT_FILE, projectText]]);
  const diagnostics: Diagnostic[] = [];
  const maps: MapDefinition[] = [];
  for (const ref of project.value.maps) {
    let text: string | undefined;
    try {
      text = await source.readText(ref.file);
    } catch (e) {
      diagnostics.push(
        fileError(
          ((e as AtlasError).code ?? "ATLAS_INTERNAL") as DiagnosticCode,
          (e as Error).message,
          ref.file,
          ref.id,
        ),
      );
      continue;
    }
    if (text === undefined) {
      diagnostics.push(
        fileError("ATLAS_MAP_UNKNOWN", `Map file '${ref.file}' of map '${ref.id}' does not exist`, ref.file, ref.id),
      );
      continue;
    }
    const map = readDocument("map", text, { file: ref.file });
    if (!map.ok) {
      diagnostics.push(...map.diagnostics);
      continue;
    }
    raw.set(ref.file, text);
    maps.push(map.value);
  }
  if (hasErrors(diagnostics)) return { ok: false, diagnostics };
  const state: ProjectState = { project: project.value, maps };
  const assets = new Map<string, Uint8Array>();
  for (const path of collectAssetPaths(state)) {
    try {
      const bytes = await source.readBytes(path);
      if (bytes) assets.set(path, bytes);
    } catch {
      // reported as missing asset by the validation
    }
  }
  return {
    ok: true,
    snapshot: { state, canonical: projectFiles(state), raw, assets, diagnostics: validateWithAssets(state, assets) },
  };
}

/** Reads a bundle (text of a *.bundle.json file). */
export function loadFromBundle(text: string, file = "bundle.json"): LoadResult {
  const read = readBundle(text, { file });
  if (!read.ok) return { ok: false, diagnostics: read.diagnostics };
  const assets = new Map<string, Uint8Array>();
  for (const [path, uri] of Object.entries(read.assets)) assets.set(path, fromDataUri(uri).bytes);
  return {
    ok: true,
    snapshot: {
      state: read.state,
      canonical: projectFiles(read.state),
      raw: new Map(),
      assets,
      diagnostics: validateWithAssets(read.state, assets),
    },
  };
}

export interface NewProjectOptions {
  readonly id: string;
  readonly name: string;
  /** First map; omitted: a project without maps. */
  readonly map?: { readonly id: string; readonly name: string; readonly width: number; readonly height: number };
}

/** A new, unsaved project: every file counts as changed. */
export function newProject(options: NewProjectOptions): ProjectSnapshot {
  const project: ProjectDefinition = {
    schemaVersion: 1,
    id: options.id,
    name: options.name,
    maps: options.map ? [{ id: options.map.id, file: `maps/${options.map.id}.map.json` }] : [],
  };
  const maps: MapDefinition[] = options.map
    ? [
        {
          schemaVersion: 1,
          id: options.map.id,
          name: options.map.name,
          bounds: { x: 0, y: 0, width: options.map.width, height: options.map.height },
          regions: [],
          layers: [{ id: "main", name: "Main", order: 0 }],
          objects: [],
          areas: [],
        },
      ]
    : [];
  const state: ProjectState = { project, maps };
  const read = readDocument("project", serializeDocument("project", project));
  if (!read.ok) {
    throw new AtlasError("ATLAS_VALIDATION_FAILED", `Invalid project: ${read.diagnostics[0]!.message}`, {
      details: { diagnostics: read.diagnostics },
    });
  }
  return { state, canonical: new Map(), raw: new Map(), assets: new Map(), diagnostics: validateProject(state) };
}

export interface SavePlan {
  /** Files to write, map files first, project file last. */
  readonly writes: readonly (readonly [path: string, text: string])[];
  /** Files of removed maps. */
  readonly removes: readonly string[];
}

/** Which files differ from the snapshot. Empty plan: nothing to save. */
export function planSave(snapshot: ProjectSnapshot, state: ProjectState): SavePlan {
  const wanted = projectFiles(state);
  const writes = [...wanted]
    .filter(([path, text]) => snapshot.canonical.get(path) !== text)
    .sort(([a], [b]) => (a === PROJECT_FILE ? 1 : b === PROJECT_FILE ? -1 : a < b ? -1 : a > b ? 1 : 0));
  const removes = [...snapshot.canonical.keys()].filter((p) => p !== PROJECT_FILE && !wanted.has(p)).sort();
  return { writes, removes };
}

export interface SaveOptions {
  /** Write even if files changed on disk since loading. */
  readonly force?: boolean;
  /** Write every file and all assets, regardless of the snapshot (saving into another directory). */
  readonly full?: boolean;
}

/** Writes the changed files; returns the new snapshot. */
export async function saveToSource(
  source: ProjectSource,
  snapshot: ProjectSnapshot,
  state: ProjectState,
  options: SaveOptions = {},
): Promise<{ snapshot: ProjectSnapshot; written: string[]; removed: string[] }> {
  if (!source.writable) {
    throw new AtlasError("ATLAS_ARGUMENT_INVALID", `'${source.name}' cannot be written in place`, {
      hint: "Download a bundle or save into a directory.",
    });
  }
  const plan = planSave(options.full ? { ...snapshot, canonical: new Map() } : snapshot, state);
  if (!options.force) {
    const conflicts: string[] = [];
    for (const path of [...plan.writes.map(([p]) => p), ...plan.removes]) {
      const now = await source.readText(path);
      if (now !== snapshot.raw.get(path)) conflicts.push(path);
    }
    if (conflicts.length) {
      throw new AtlasError("ATLAS_REVISION_CONFLICT", "Files changed on disk since the project was loaded", {
        details: { files: conflicts },
        hint: "Reload the project, or save anyway to overwrite the changes.",
      });
    }
  }
  const raw = new Map(snapshot.raw);
  const written: string[] = [];
  if (options.full) {
    for (const [path, bytes] of [...snapshot.assets].sort(([a], [b]) => (a < b ? -1 : 1))) {
      await source.write(path, bytes);
      written.push(path);
    }
  }
  for (const [path, text] of plan.writes) {
    await source.write(path, text);
    raw.set(path, text);
    written.push(path);
  }
  for (const path of plan.removes) {
    await source.remove(path);
    raw.delete(path);
  }
  return {
    snapshot: {
      state,
      canonical: projectFiles(state),
      raw,
      assets: snapshot.assets,
      diagnostics: validateWithAssets(state, snapshot.assets),
    },
    written,
    removed: [...plan.removes],
  };
}

/** Bundle text (canonical, like `atlas export`); assets embedded when available. */
export function bundleText(state: ProjectState, assets: ReadonlyMap<string, Uint8Array>, embed = true): string {
  const bundle = createBundle(state, {
    validate: false,
    ...(embed ? { embedAssets: (p: string) => assets.get(p) } : {}),
  });
  return serializeDocument("bundle", bundle);
}
