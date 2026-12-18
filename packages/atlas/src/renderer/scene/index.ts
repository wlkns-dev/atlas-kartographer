/**
 * @module renderer/scene
 * Pure SVG scene builder (ADR-0005). DOM-free; runs in Node and browsers.
 * @since 0.1.0
 */

import { buildSceneModel, type SceneInput } from "./model.js";
import { renderSceneSvg } from "./svg.js";

/** Renders one map for a camera and viewport as a standalone SVG document. */
export function buildScene(input: SceneInput): string {
  return renderSceneSvg(buildSceneModel(input));
}

export * from "./model.js";
export * from "./style.js";
export { renderSceneSvg, escapeXml } from "./svg.js";
export * from "./control.js";
