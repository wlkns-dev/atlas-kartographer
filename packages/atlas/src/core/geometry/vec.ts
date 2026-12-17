/**
 * @module core/geometry/vec
 * 2D vectors and axis-aligned rectangles in an arbitrary (world) space.
 * Pure functions, no allocation beyond the returned values.
 * @since 0.1.0
 */

/** A 2D position or vector `[x, y]`. */
export type Vec2 = readonly [number, number];

/** Axis-aligned rectangle with positive width and height. */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export const vec = (x: number, y: number): Vec2 => [x, y];
export const add = (a: Vec2, b: Vec2): Vec2 => [a[0] + b[0], a[1] + b[1]];
export const sub = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
export const scale = (a: Vec2, f: number): Vec2 => [a[0] * f, a[1] * f];
export const dot = (a: Vec2, b: Vec2): number => a[0] * b[0] + a[1] * b[1];
/** z-component of the 3D cross product; > 0 if b is counter-clockwise of a (y up). */
export const cross = (a: Vec2, b: Vec2): number => a[0] * b[1] - a[1] * b[0];
export const lengthSquared = (a: Vec2): number => a[0] * a[0] + a[1] * a[1];
export const length = (a: Vec2): number => Math.sqrt(lengthSquared(a));
export const distanceSquared = (a: Vec2, b: Vec2): number => {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return dx * dx + dy * dy;
};
export const distance = (a: Vec2, b: Vec2): number => Math.sqrt(distanceSquared(a, b));
export const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export const isFiniteVec = (a: Vec2): boolean => Number.isFinite(a[0]) && Number.isFinite(a[1]);
export const vecEquals = (a: Vec2, b: Vec2, epsilon = 0): boolean =>
  Math.abs(a[0] - b[0]) <= epsilon && Math.abs(a[1] - b[1]) <= epsilon;

export function isValidRect(r: Rect): boolean {
  return (
    Number.isFinite(r.x) &&
    Number.isFinite(r.y) &&
    Number.isFinite(r.width) &&
    Number.isFinite(r.height) &&
    r.width > 0 &&
    r.height > 0
  );
}

export const rectCenter = (r: Rect): Vec2 => [r.x + r.width / 2, r.y + r.height / 2];

/** Inclusive containment (points on the border are inside). */
export const rectContains = (r: Rect, p: Vec2): boolean =>
  p[0] >= r.x && p[0] <= r.x + r.width && p[1] >= r.y && p[1] <= r.y + r.height;

/** True if the rectangles overlap or touch. */
export const rectsIntersect = (a: Rect, b: Rect): boolean =>
  a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;

export function rectUnion(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

/** Intersection of two rectangles, or null if they do not overlap with positive area. */
export function rectIntersection(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : null;
}

/** Grows (or shrinks with negative values) a rectangle on all sides. */
export const rectExpand = (r: Rect, margin: number): Rect => ({
  x: r.x - margin,
  y: r.y - margin,
  width: r.width + 2 * margin,
  height: r.height + 2 * margin,
});

/**
 * Bounding box of points. Degenerate extents (all points on a line) yield
 * width/height 0; callers that need a valid Rect must check isValidRect.
 * Returns null for an empty list.
 */
export function boundsOfPoints(points: Iterable<Vec2>): Rect | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p[0] < minX) minX = p[0];
    if (p[1] < minY) minY = p[1];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] > maxY) maxY = p[1];
  }
  return minX === Infinity ? null : { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}
