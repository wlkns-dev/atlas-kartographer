/**
 * @module tools/project/bundle-io
 * Writes a project directory from a bundle (import, template, project
 * export): `atlas.project.json`, the map files named in the project and
 * the embedded assets. All paths go through the sandbox of the target.
 * @since 0.4.0
 */

import { readdir } from "node:fs/promises";
import {
  AtlasError,
  computeRevision,
  fromDataUri,
  hasErrors,
  readBundle,
  serializeDocument,
  type AtlasBundle,
  type Diagnostic,
} from "atlas-kartographer";
import { hashFile, sha256, writeFileAtomic } from "./files.js";
import { appendJournal, JOURNAL_PATH } from "./journal.js";
import { PROJECT_FILE } from "./project.js";
import { createSandbox } from "./sandbox.js";

export interface WriteBundleOptions {
  /** Allow a non-empty target and replace files with other content. */
  readonly overwrite?: boolean;
  readonly dryRun?: boolean;
  readonly tool?: string;
  readonly clock?: () => Date;
  readonly journal?: boolean;
}

export interface WriteBundleResult {
  readonly root: string;
  readonly files: readonly string[];
  readonly revision: string;
  readonly diagnostics: readonly Diagnostic[];
}

/**
 * Writes the bundle as a project directory into `rootDir` (must exist).
 * Fails on structural or validation errors before writing anything.
 */
export async function writeProjectFromBundle(
  rootDir: string,
  input: AtlasBundle | string | unknown,
  options: WriteBundleOptions = {},
): Promise<WriteBundleResult> {
  const read = readBundle(input);
  if (!read.ok || hasErrors(read.diagnostics)) {
    const diagnostics = [...read.diagnostics];
    throw new AtlasError(
      read.ok ? "ATLAS_VALIDATION_FAILED" : "ATLAS_SCHEMA_INVALID",
      `Bundle cannot be imported: ${diagnostics.find((d) => d.severity === "error")?.message ?? "invalid"}`,
      { details: { diagnostics: diagnostics.slice(0, 50) } },
    );
  }
  const sandbox = await createSandbox(rootDir);
  const visible = (await readdir(sandbox.root)).filter((n) => !n.startsWith("."));
  if (visible.length && !options.overwrite) {
    throw new AtlasError("ATLAS_WRITE_WOULD_OVERWRITE", `Directory '${rootDir}' is not empty`, {
      details: { entries: visible.slice(0, 10) },
      hint: "Import into an empty directory or pass overwrite (CLI: --yes).",
    });
  }
  const { state, assets } = read;
  const files = new Map<string, string | Uint8Array>();
  const project = { ...state.project };
  delete (project as { $schema?: string }).$schema;
  files.set(PROJECT_FILE, serializeDocument("project", project));
  const byId = new Map(state.project.maps.map((m) => [m.id, m.file]));
  for (const map of state.maps) {
    const m = { ...map };
    delete (m as { $schema?: string }).$schema;
    files.set(byId.get(map.id)!, serializeDocument("map", m));
  }
  for (const [path, uri] of Object.entries(assets)) files.set(path, fromDataUri(uri).bytes);
  // Resolve every target first: a bad path fails before anything is written.
  const targets = new Map<string, string>();
  for (const rel of files.keys()) targets.set(rel, await sandbox.resolve(rel));
  const written: string[] = [];
  for (const [rel, data] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const target = targets.get(rel)!;
    const existing = await hashFile(target);
    if (existing === sha256(data)) continue;
    if (existing !== null && !options.overwrite) {
      throw new AtlasError("ATLAS_WRITE_WOULD_OVERWRITE", `'${rel}' already exists`, { details: { file: rel } });
    }
    written.push(rel);
    if (!options.dryRun) await writeFileAtomic(target, data);
  }
  const revision = computeRevision(state);
  if (!options.dryRun && options.journal !== false && written.length) {
    await appendJournal(await sandbox.resolve(JOURNAL_PATH), {
      time: (options.clock ?? (() => new Date()))().toISOString(),
      tool: options.tool ?? "api",
      action: "project.import",
      revisionAfter: revision,
      files: written,
    });
  }
  return { root: sandbox.root, files: written, revision, diagnostics: read.diagnostics };
}
