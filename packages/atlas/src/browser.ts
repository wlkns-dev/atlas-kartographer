/**
 * @module browser
 * Entry of the single-file browser build (ADR-0012): `dist/atlas.iife.js`
 * defines the global `Atlas` with the library API and `Atlas.renderer`.
 * @since 0.1.0
 */

export * from "./index.js";
export * as renderer from "./renderer/index.js";
