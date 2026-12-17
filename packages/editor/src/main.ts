/**
 * @module editor/main
 * Entry point of the Atlas editor (browser application, brief §15).
 * @since 0.5.0
 */

import example from "./examples/neutral-archipelago.bundle.json" with { type: "json" };
import { mountEditor, type Editor } from "./ui/app.js";
import { browserPlatform } from "./ui/platform.js";

declare global {
  interface Window {
    /** The running editor, for debugging and end-to-end tests. */
    atlasEditor?: Editor;
  }
}

window.atlasEditor = mountEditor(document.getElementById("app")!, { platform: browserPlatform(), example });
