/**
 * @module core/geometry/affine
 * 2D affine transforms in SVG matrix order `[a, b, c, d, e, f]`:
 *   x' = a·x + c·y + e
 *   y' = b·x + d·y + f
 * Used for image placement (image → world) and cameras (world → screen).
 * @since 0.1.0
 */

import { AtlasError } from "../errors.js";
import type { Rect, Vec2 } from "./vec.js";

export type Affine = readonly [a: number, b: number, c: number, d: number, e: number, f: number];

export const IDENTITY: Affine = [1, 0, 0, 1, 0, 0];

/** Relative threshold below which a matrix is treated as singular. */
const SINGULAR_EPSILON = 1e-12;

export const applyAffine = (m: Affine, p: Vec2): Vec2 => [
  m[0] * p[0] + m[2] * p[1] + m[4],
  m[1] * p[0] + m[3] * p[1] + m[5],
];

/** Applies only the linear part (no translation): for direction vectors and sizes. */
export const applyAffineVector = (m: Affine, v: Vec2): Vec2 => [m[0] * v[0] + m[2] * v[1], m[1] * v[0] + m[3] * v[1]];

export const determinant = (m: Affine): number => m[0] * m[3] - m[1] * m[2];

/** `multiply(m, n)` applies n first, then m: (m·n)(p) = m(n(p)). */
export function multiplyAffine(m: Affine, n: Affine): Affine {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

/**
 * True if the matrix cannot be inverted reliably. The determinant is compared
 * relative to the magnitude of the linear part so the test is scale-invariant.
 */
export function isSingular(m: Affine): boolean {
  const det = determinant(m);
  const norm = Math.max(Math.abs(m[0]), Math.abs(m[1]), Math.abs(m[2]), Math.abs(m[3]));
  if (!Number.isFinite(det) || norm === 0) return true;
  return Math.abs(det) <= SINGULAR_EPSILON * norm * norm;
}

/** Inverse transform. Throws ATLAS_REGION_PLACEMENT_SINGULAR if not invertible. */
export function invertAffine(m: Affine): Affine {
  if (isSingular(m) || !m.every(Number.isFinite)) {
    throw new AtlasError("ATLAS_REGION_PLACEMENT_SINGULAR", "Affine transform is not invertible", {
      details: { matrix: [...m], determinant: determinant(m) },
      hint: "Width and height of a placement must be non-zero and control points must not be collinear.",
    });
  }
  const [a, b, c, d, e, f] = m;
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

/** Maps the unit square [0,1]² onto `rect` (image → world for a rect placement). */
export const affineFromRect = (r: Rect): Affine => [r.width, 0, 0, r.height, r.x, r.y];

/** Maps `from` onto `to` (both rectangles), axis-aligned. */
export function affineRectToRect(from: Rect, to: Rect): Affine {
  const sx = to.width / from.width;
  const sy = to.height / from.height;
  return [sx, 0, 0, sy, to.x - from.x * sx, to.y - from.y * sy];
}

export interface ControlPoint {
  readonly from: Vec2;
  readonly to: Vec2;
}

export interface AffineFit {
  readonly matrix: Affine;
  /** Root mean square of the residual distances in target units. */
  readonly rmsError: number;
  /** Largest residual distance in target units. */
  readonly maxError: number;
}

/**
 * Least-squares affine fit mapping each `from` to its `to`.
 * Needs at least three non-collinear source points; exactly three give an exact
 * solution. Deterministic (plain arithmetic, fixed elimination order).
 */
export function fitAffine(points: readonly ControlPoint[]): AffineFit {
  if (points.length < 3) {
    throw new AtlasError("ATLAS_REGION_PLACEMENT_SINGULAR", "At least 3 control points are required", {
      details: { count: points.length },
    });
  }
  // Centre the source points to improve conditioning, then solve the normal
  // equations (3×3, symmetric) once for x' and once for y'.
  let mx = 0;
  let my = 0;
  for (const p of points) {
    mx += p.from[0];
    my += p.from[1];
  }
  mx /= points.length;
  my /= points.length;

  let suu = 0,
    suv = 0,
    svv = 0,
    su = 0,
    sv = 0;
  let sux = 0,
    svx = 0,
    sx = 0,
    suy = 0,
    svy = 0,
    sy = 0;
  for (const { from, to } of points) {
    const u = from[0] - mx;
    const v = from[1] - my;
    suu += u * u;
    suv += u * v;
    svv += v * v;
    su += u;
    sv += v;
    sux += u * to[0];
    svx += v * to[0];
    sx += to[0];
    suy += u * to[1];
    svy += v * to[1];
    sy += to[1];
  }
  const n = points.length;
  const normal = [
    [suu, suv, su],
    [suv, svv, sv],
    [su, sv, n],
  ];
  const scaleRef = Math.max(suu, svv, 1e-300);
  const [a, c, e0] = solve3(normal, [sux, svx, sx], scaleRef);
  const [b, d, f0] = solve3(normal, [suy, svy, sy], scaleRef);
  // Undo the centring: x' = a(u+mx…) → translation shifts by −(a·mx + c·my).
  const matrix: Affine = [a, b, c, d, e0 - a * mx - c * my, f0 - b * mx - d * my];

  let sumSq = 0;
  let maxError = 0;
  for (const { from, to } of points) {
    const r = applyAffine(matrix, from);
    const dx = r[0] - to[0];
    const dy = r[1] - to[1];
    const err = Math.sqrt(dx * dx + dy * dy);
    sumSq += err * err;
    if (err > maxError) maxError = err;
  }
  return { matrix, rmsError: Math.sqrt(sumSq / n), maxError };
}

/** Gaussian elimination with partial pivoting for a 3×3 system. */
function solve3(matrix: number[][], rhs: number[], scaleRef: number): [number, number, number] {
  const m = matrix.map((row, i) => [...row, rhs[i]!]);
  for (let col = 0; col < 3; col++) {
    let pivot = col;
    for (let r = col + 1; r < 3; r++) if (Math.abs(m[r]![col]!) > Math.abs(m[pivot]![col]!)) pivot = r;
    if (Math.abs(m[pivot]![col]!) <= 1e-12 * scaleRef) {
      throw new AtlasError("ATLAS_REGION_PLACEMENT_SINGULAR", "Control points are collinear or coincident", {
        hint: "Use at least three control points that do not lie on one line.",
      });
    }
    [m[col], m[pivot]] = [m[pivot]!, m[col]!];
    for (let r = col + 1; r < 3; r++) {
      const factor = m[r]![col]! / m[col]![col]!;
      for (let k = col; k < 4; k++) m[r]![k]! -= factor * m[col]![k]!;
    }
  }
  const x = [0, 0, 0];
  for (let r = 2; r >= 0; r--) {
    let s = m[r]![3]!;
    for (let k = r + 1; k < 3; k++) s -= m[r]![k]! * x[k]!;
    x[r] = s / m[r]![r]!;
  }
  return [x[0]!, x[1]!, x[2]!];
}
