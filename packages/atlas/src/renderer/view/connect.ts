/**
 * @module renderer/view/connect
 * Keeps a MapView in sync with an Atlas instance: every model event
 * re-renders the view from the merged state (definition + overlay).
 * @since 0.3.0
 */

import type { Atlas, Unsubscribe } from "../../runtime/atlas.js";

/** The part of MapView that `connectAtlas` needs. */
export interface AtlasViewTarget {
  setState(state: ReturnType<Atlas["state"]>): void;
}

/**
 * Pushes `atlas.state()` into the view now and after every model event.
 * Returns a function that stops the synchronisation.
 */
export function connectAtlas(view: AtlasViewTarget, atlas: Atlas): Unsubscribe {
  view.setState(atlas.state());
  return atlas.on("*", () => view.setState(atlas.state()));
}
