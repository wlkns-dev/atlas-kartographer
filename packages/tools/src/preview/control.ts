/**
 * @module tools/preview/control
 * Control images as PNG or SVG (ATLAS-027). Builds on `buildControlImage`
 * from the renderer and rasterizes with resvg. Project images are stored
 * under `.atlas/previews/` like previews (a cache, allowed in read-only mode).
 * @since 0.7.0
 */

import { buildControlImage, type ControlImage, type ControlImageOptions } from "atlas-kartographer/renderer";
import { AtlasError, type ProjectState } from "atlas-kartographer";
import { sha256, writeFileAtomic } from "../project/files.js";
import type { ProjectDirectory } from "../project/project.js";
import { PREVIEW_DIR } from "./project-preview.js";
import { rasterizeResvg } from "./preview.js";

export interface ControlRenderOptions extends ControlImageOptions {
  /** Default "png". */
  readonly format?: "png" | "svg";
}

export interface ControlRenderResult extends ControlImage {
  readonly png?: Uint8Array;
}

export async function renderControlImage(
  state: ProjectState,
  options: ControlRenderOptions,
): Promise<ControlRenderResult> {
  const format = options?.format ?? "png";
  if (format !== "png" && format !== "svg")
    throw new AtlasError("ATLAS_ARGUMENT_INVALID", "format must be 'png' or 'svg'", { details: { format } });
  const image = buildControlImage(state, options);
  return format === "svg" ? image : { ...image, png: await rasterizeResvg(image.svg) };
}

export interface ProjectControlOptions extends ControlRenderOptions {
  /** Write the image to `.atlas/previews/` (default true). */
  readonly save?: boolean;
}

export interface ProjectControlResult extends ControlRenderResult {
  /** Project-relative file, if saved. */
  readonly file?: string;
}

export async function controlImageProject(
  project: ProjectDirectory,
  options: ProjectControlOptions,
): Promise<ProjectControlResult> {
  const result = await renderControlImage(project.state(), options);
  if (options.save === false) return result;
  const data = result.png ?? result.svg;
  const ext = result.png ? "png" : "svg";
  const file = `${PREVIEW_DIR}/${result.map}-${result.kind}-${sha256(data).slice(0, 12)}.${ext}`;
  await writeFileAtomic(await project.sandbox.resolve(file), data);
  return { ...result, file };
}
