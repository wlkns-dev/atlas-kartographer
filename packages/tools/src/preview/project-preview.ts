/**
 * @module tools/preview/project-preview
 * Previews of a project directory: assets come from the sandbox, the image
 * is stored under `.atlas/previews/<map>-<hash>.<ext>` (MCP resource
 * `atlas://previews/<name>`). Allowed in read-only mode: previews are a cache,
 * not project data.
 * @since 0.4.0
 */

import { readFile } from "node:fs/promises";
import { collectAssetPaths } from "atlas-kartographer";
import { sha256, writeFileAtomic } from "../project/files.js";
import type { ProjectDirectory } from "../project/project.js";
import { renderPreview, type PreviewOptions, type PreviewResult } from "./preview.js";

export const PREVIEW_DIR = ".atlas/previews";

export interface ProjectPreviewOptions extends PreviewOptions {
  /** Write the image to `.atlas/previews/` (default true). */
  readonly save?: boolean;
}

export interface ProjectPreviewResult extends PreviewResult {
  /** Project-relative file, if saved. */
  readonly file?: string;
}

export async function previewProject(
  project: ProjectDirectory,
  options: ProjectPreviewOptions,
): Promise<ProjectPreviewResult> {
  const state = project.state();
  const bytes = new Map<string, Uint8Array>();
  for (const path of collectAssetPaths(state)) {
    try {
      bytes.set(path, new Uint8Array(await readFile(await project.sandbox.resolve(path))));
    } catch {
      // Missing or outside: renderPreview reports it as a warning and draws a placeholder.
    }
  }
  const result = await renderPreview(state, options, (p) => bytes.get(p));
  if (options.save === false) return result;
  const data = result.png ?? result.svg;
  const ext = result.png ? "png" : "svg";
  const file = `${PREVIEW_DIR}/${result.map}-${sha256(data).slice(0, 12)}.${ext}`;
  await writeFileAtomic(await project.sandbox.resolve(file), data);
  return { ...result, file };
}
