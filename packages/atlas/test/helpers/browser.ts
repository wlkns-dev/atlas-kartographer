/**
 * Browser test harness: bundles the renderer with esbuild (in memory) and
 * drives the pre-installed Chromium through Playwright.
 */
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

// Playwright is resolved via require so the pre-installed browser build matches.
const require = createRequire(import.meta.url);

// Minimal structural types of the Playwright API used in tests.
export interface Mouse {
  move(x: number, y: number, o?: { steps?: number }): Promise<void>;
  down(): Promise<void>;
  up(): Promise<void>;
  click(x: number, y: number): Promise<void>;
  wheel(dx: number, dy: number): Promise<void>;
}
export interface Page {
  setContent(html: string): Promise<void>;
  addScriptTag(o: { content: string }): Promise<unknown>;
  evaluate<R, A = undefined>(fn: (arg: A) => R | Promise<R>, arg?: A): Promise<R>;
  mouse: Mouse;
  keyboard: { press(key: string): Promise<void> };
  close(): Promise<void>;
}
export interface Browser {
  newPage(o?: { viewport?: { width: number; height: number } }): Promise<Page>;
  close(): Promise<void>;
}

export async function launchBrowser(): Promise<Browser> {
  const { chromium } = require("playwright") as { chromium: { launch(): Promise<Browser> } };
  return chromium.launch();
}

let bundle: Promise<string> | undefined;
/** IIFE bundle exposing `window.AtlasRenderer`. */
export function rendererBundle(): Promise<string> {
  bundle ??= build({
    entryPoints: [fileURLToPath(new URL("../../src/renderer/index.ts", import.meta.url))],
    bundle: true,
    write: false,
    format: "iife",
    globalName: "AtlasRenderer",
    target: "es2022",
  }).then((r) => r.outputFiles[0]!.text);
  return bundle;
}

let full: Promise<string> | undefined;
/** IIFE bundle of the browser entry (core, runtime, ops, renderer) exposing `window.Atlas`. */
export function browserBundle(): Promise<string> {
  full ??= build({
    entryPoints: [fileURLToPath(new URL("../../src/browser.ts", import.meta.url))],
    bundle: true,
    write: false,
    format: "iife",
    globalName: "Atlas",
    target: "es2022",
  }).then((r) => r.outputFiles[0]!.text);
  return full;
}
