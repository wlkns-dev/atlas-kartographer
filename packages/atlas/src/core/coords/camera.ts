/**
 * @module core/coords/camera
 * World ↔ screen mapping for a view (ADR-0004). The camera scales uniformly
 * and never rotates. Screen coordinates are CSS pixels relative to the top
 * left of the viewport.
 *
 *   sx = (x − cx) · zoom + width / 2
 *   sy = (y − cy) · zoom + height / 2
 *
 * Pure functions only; the renderer owns the mutable view state.
 * @since 0.1.0
 */

import { AtlasError } from "../errors.js";
import type { Affine } from "../geometry/affine.js";
import { isValidRect, rectCenter, type Rect, type Vec2 } from "../geometry/vec.js";

export interface Camera {
  /** World position shown in the centre of the viewport. */
  readonly center: Vec2;
  /** Screen pixels per world unit (> 0). */
  readonly zoom: number;
}

export interface Viewport {
  readonly width: number;
  readonly height: number;
}

export interface ZoomLimits {
  readonly minZoom?: number;
  readonly maxZoom?: number;
}

function assertCamera(camera: Camera): void {
  if (!(camera.zoom > 0) || !Number.isFinite(camera.zoom) || !camera.center.every(Number.isFinite)) {
    throw new AtlasError("ATLAS_ARGUMENT_INVALID", "Camera needs a finite centre and a positive zoom", {
      details: { center: [...camera.center], zoom: camera.zoom },
    });
  }
}

function assertViewport(vp: Viewport): void {
  if (!(vp.width > 0 && vp.height > 0 && Number.isFinite(vp.width) && Number.isFinite(vp.height))) {
    throw new AtlasError("ATLAS_ARGUMENT_INVALID", "Viewport width and height must be positive", {
      details: { width: vp.width, height: vp.height },
    });
  }
}

export function worldToScreen(camera: Camera, vp: Viewport, p: Vec2): Vec2 {
  return [
    (p[0] - camera.center[0]) * camera.zoom + vp.width / 2,
    (p[1] - camera.center[1]) * camera.zoom + vp.height / 2,
  ];
}

export function screenToWorld(camera: Camera, vp: Viewport, s: Vec2): Vec2 {
  return [
    (s[0] - vp.width / 2) / camera.zoom + camera.center[0],
    (s[1] - vp.height / 2) / camera.zoom + camera.center[1],
  ];
}

/** world → screen as an affine matrix (e.g. for an SVG `transform`). */
export function cameraToAffine(camera: Camera, vp: Viewport): Affine {
  assertCamera(camera);
  const z = camera.zoom;
  return [z, 0, 0, z, vp.width / 2 - camera.center[0] * z, vp.height / 2 - camera.center[1] * z];
}

/** The world rectangle currently visible in the viewport. */
export function visibleWorldRect(camera: Camera, vp: Viewport): Rect {
  const w = vp.width / camera.zoom;
  const h = vp.height / camera.zoom;
  return { x: camera.center[0] - w / 2, y: camera.center[1] - h / 2, width: w, height: h };
}

export function clampZoom(zoom: number, limits: ZoomLimits = {}): number {
  const min = limits.minZoom ?? 0;
  const max = limits.maxZoom ?? Infinity;
  return Math.min(Math.max(zoom, min), max);
}

export interface FitOptions extends ZoomLimits {
  /** Free space on each side in screen pixels. Default 0. */
  readonly padding?: number;
  /** Zoom used when the target has no extent (a single point). Default 1. */
  readonly pointZoom?: number;
}

/**
 * Camera that shows `bounds` completely and centred. Zero-width or zero-height
 * bounds (a point or a straight line) are handled: the finite axis decides,
 * a point uses `pointZoom`.
 */
export function fitCamera(bounds: Rect, vp: Viewport, options: FitOptions = {}): Camera {
  assertViewport(vp);
  if (
    ![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite) ||
    bounds.width < 0 ||
    bounds.height < 0
  ) {
    throw new AtlasError("ATLAS_ARGUMENT_INVALID", "Fit target must be a finite rectangle", { details: { bounds } });
  }
  const pad = Math.max(0, options.padding ?? 0);
  const availW = Math.max(1, vp.width - 2 * pad);
  const availH = Math.max(1, vp.height - 2 * pad);
  const zx = bounds.width > 0 ? availW / bounds.width : Infinity;
  const zy = bounds.height > 0 ? availH / bounds.height : Infinity;
  let zoom = Math.min(zx, zy);
  if (zoom === Infinity) zoom = options.pointZoom ?? 1;
  return { center: rectCenter(bounds), zoom: clampZoom(zoom, options) };
}

/**
 * Multiplies the zoom by `factor` while keeping the world point under
 * `screenPoint` fixed on screen (mouse wheel, pinch). Respects limits.
 */
export function zoomAt(
  camera: Camera,
  vp: Viewport,
  screenPoint: Vec2,
  factor: number,
  limits: ZoomLimits = {},
): Camera {
  assertCamera(camera);
  if (!(factor > 0) || !Number.isFinite(factor)) {
    throw new AtlasError("ATLAS_ARGUMENT_INVALID", "Zoom factor must be positive and finite", { details: { factor } });
  }
  const anchor = screenToWorld(camera, vp, screenPoint);
  const zoom = clampZoom(camera.zoom * factor, limits);
  // Solve for the centre so that anchor maps back to screenPoint at the new zoom.
  const center: Vec2 = [
    anchor[0] - (screenPoint[0] - vp.width / 2) / zoom,
    anchor[1] - (screenPoint[1] - vp.height / 2) / zoom,
  ];
  return { center, zoom };
}

/** Moves the view by a screen-space delta (dragging the map by `delta`). */
export function panBy(camera: Camera, screenDelta: Vec2): Camera {
  return {
    center: [camera.center[0] - screenDelta[0] / camera.zoom, camera.center[1] - screenDelta[1] / camera.zoom],
    zoom: camera.zoom,
  };
}

/**
 * Keeps the view on `bounds` (expanded by `margin` world units). On an axis
 * where the view is larger than the bounds, the bounds are centred instead.
 */
export function constrainCamera(camera: Camera, vp: Viewport, bounds: Rect, margin = 0): Camera {
  if (!isValidRect(bounds)) return camera;
  const halfW = vp.width / camera.zoom / 2;
  const halfH = vp.height / camera.zoom / 2;
  const minX = bounds.x - margin;
  const maxX = bounds.x + bounds.width + margin;
  const minY = bounds.y - margin;
  const maxY = bounds.y + bounds.height + margin;
  const clampAxis = (c: number, half: number, lo: number, hi: number) =>
    hi - lo <= 2 * half ? (lo + hi) / 2 : Math.min(Math.max(c, lo + half), hi - half);
  return {
    center: [clampAxis(camera.center[0], halfW, minX, maxX), clampAxis(camera.center[1], halfH, minY, maxY)],
    zoom: camera.zoom,
  };
}
