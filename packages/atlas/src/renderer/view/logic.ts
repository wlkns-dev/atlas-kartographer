/**
 * @module renderer/view/logic
 * DOM-free building blocks of the MapView: state composition, camera
 * limits and gestures, fit targets and keyboard mapping. Unit-tested in
 * Node; the DOM glue in map-view.ts is tested in a real browser.
 * @since 0.1.0
 */

import { AtlasError } from "../../core/errors.js";
import {
  clampZoom,
  constrainCamera,
  fitCamera,
  screenToWorld,
  type Camera,
  type Viewport,
  type ZoomLimits,
} from "../../core/coords/camera.js";
import { boundsOfGeometry, distanceToSegment, pointInPolygon } from "../../core/geometry/algorithms.js";
import { rectUnion, type Rect, type Vec2 } from "../../core/geometry/vec.js";
import type { MapDefinition } from "../../core/model/types.js";
import type { SceneItem, SceneModel } from "../scene/model.js";

/** Interaction states, applied after consumer states in this order. */
export interface InteractionState {
  readonly hover: string | null;
  readonly focus: string | null;
  readonly selected: string | null;
}

/** Consumer states first, then hover, focus, selected (most important last). */
export function composeStates(
  external: Readonly<Record<string, readonly string[]>>,
  ui: InteractionState,
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [id, list] of Object.entries(external)) if (list.length) out[id] = [...list];
  const add = (id: string | null, s: string) => {
    if (id !== null) (out[id] ??= []).push(s);
  };
  add(ui.hover, "hover");
  add(ui.focus, "focus");
  add(ui.selected, "selected");
  return out;
}

export type FitTarget =
  | "map"
  | Rect
  | { readonly region: string }
  | { readonly objects: readonly string[] }
  | { readonly areas: readonly string[] };

/** World rectangle of a fit target. Throws ATLAS_REF_UNKNOWN / ATLAS_OBJECT_UNKNOWN. */
export function fitTargetBounds(map: MapDefinition, target: FitTarget): Rect {
  if (target === "map") return map.bounds;
  if ("width" in target) return target;
  if ("region" in target) {
    const r = map.regions.find((x) => x.id === target.region);
    if (!r) throw new AtlasError("ATLAS_REF_UNKNOWN", `Unknown region '${target.region}'`, { details: target });
    return r.bounds;
  }
  const [list, ids, code] =
    "objects" in target
      ? ([map.objects, target.objects, "ATLAS_OBJECT_UNKNOWN"] as const)
      : ([map.areas, target.areas, "ATLAS_REF_UNKNOWN"] as const);
  let out: Rect | undefined;
  for (const id of ids) {
    const item = list.find((x) => x.id === id);
    if (!item) throw new AtlasError(code, `Unknown id '${id}' in map '${map.id}'`, { details: { id } });
    const b = boundsOfGeometry(item.geometry)!;
    out = out ? rectUnion(out, b) : b;
  }
  if (!out) throw new AtlasError("ATLAS_ARGUMENT_INVALID", "Fit target lists no ids");
  return out;
}

export interface ViewLimitsOptions {
  /** Absolute zoom limits; default min = whole map visible, max = 16 × that. */
  readonly minZoom?: number;
  readonly maxZoom?: number;
  /** "bounds" (default): keep the view on the map; "none": free. */
  readonly constrain?: "bounds" | "none";
}

export function zoomLimits(map: MapDefinition, vp: Viewport, o: ViewLimitsOptions): Required<ZoomLimits> {
  const fit = fitCamera(map.bounds, vp).zoom;
  const minZoom = o.minZoom ?? (o.constrain === "none" ? fit / 4 : fit);
  return { minZoom, maxZoom: Math.max(minZoom, o.maxZoom ?? fit * 16) };
}

/** Applies zoom limits and (optionally) the bounds constraint. */
export function limitCamera(camera: Camera, vp: Viewport, map: MapDefinition, o: ViewLimitsOptions): Camera {
  const zoom = clampZoom(camera.zoom, zoomLimits(map, vp, o));
  const c = { center: camera.center, zoom };
  return o.constrain === "none" ? c : constrainCamera(c, vp, map.bounds);
}

/** Zoom factor for a wheel event (deltaMode 0 = pixels, 1 = lines, 2 = pages). */
export function wheelZoomFactor(deltaY: number, deltaMode = 0): number {
  const px = deltaY * (deltaMode === 1 ? 16 : deltaMode === 2 ? 400 : 1);
  return Math.pow(2, -Math.max(-500, Math.min(500, px)) / 300);
}

const mid = (a: Vec2, b: Vec2): Vec2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const dist = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * Two-finger gesture: the world point under the previous midpoint ends up
 * under the new midpoint, zoom changes with the finger distance.
 */
export function pinchCamera(
  camera: Camera,
  vp: Viewport,
  previous: readonly [Vec2, Vec2],
  next: readonly [Vec2, Vec2],
  limits: ZoomLimits = {},
): Camera {
  const d0 = dist(previous[0], previous[1]);
  const d1 = dist(next[0], next[1]);
  const factor = d0 > 0 && d1 > 0 ? d1 / d0 : 1;
  const zoom = clampZoom(camera.zoom * factor, limits);
  const anchor = screenToWorld(camera, vp, mid(previous[0], previous[1]));
  const m = mid(next[0], next[1]);
  return { center: [anchor[0] - (m[0] - vp.width / 2) / zoom, anchor[1] - (m[1] - vp.height / 2) / zoom], zoom };
}

export type KeyAction =
  | { readonly type: "pan"; readonly delta: Vec2 }
  | { readonly type: "zoom"; readonly factor: number }
  | { readonly type: "reset" }
  | { readonly type: "activate" }
  | { readonly type: "clear" };

export const PAN_STEP = 64;

/**
 * Keyboard mapping. On an object: Enter/Space activate. Anywhere in the map:
 * arrows pan, +/- zoom, 0 resets, Escape clears the selection.
 */
export function keyAction(key: string, onObject: boolean): KeyAction | null {
  switch (key) {
    case "Enter":
    case " ":
      return onObject ? { type: "activate" } : null;
    case "Escape":
      return { type: "clear" };
    case "ArrowLeft":
      return { type: "pan", delta: [PAN_STEP, 0] };
    case "ArrowRight":
      return { type: "pan", delta: [-PAN_STEP, 0] };
    case "ArrowUp":
      return { type: "pan", delta: [0, PAN_STEP] };
    case "ArrowDown":
      return { type: "pan", delta: [0, -PAN_STEP] };
    case "+":
    case "=":
      return { type: "zoom", factor: 1.25 };
    case "-":
    case "_":
      return { type: "zoom", factor: 0.8 };
    case "0":
      return { type: "reset" };
    default:
      return null;
  }
}

/**
 * Interactive object at a screen point, using the scene model (topmost
 * first). `tolerance` widens markers and lines, e.g. for touch input.
 */
export function hitTest(model: SceneModel, p: Vec2, tolerance = 0): string | null {
  for (let l = model.layers.length - 1; l >= 0; l--) {
    const items = model.layers[l]!.items;
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i]!;
      if (it.interactive && hits(it, p, tolerance)) return it.id;
    }
  }
  return null;
}

function hits(it: SceneItem, p: Vec2, tol: number): boolean {
  const s = it.shape;
  switch (s.type) {
    case "Point":
      return Math.hypot(p[0] - s.at[0], p[1] - s.at[1]) <= it.style.marker.size / 2 + it.style.marker.strokeWidth + tol;
    case "LineString":
      for (let i = 1; i < s.points.length; i++) {
        if (distanceToSegment(p, s.points[i - 1]!, s.points[i]!) <= it.style.line.width / 2 + tol) return true;
      }
      return false;
    case "Polygon":
      return pointInPolygon(p, { type: "Polygon", coordinates: s.rings });
  }
}
