/**
 * @module core/geometry/algorithms
 * Spatial predicates and measurements on Atlas geometries: bounding boxes,
 * point-in-polygon (holes supported), distances and intersection tests.
 *
 * Conventions:
 * - Boundaries count as inside (a point on a polygon edge or hole edge is in
 *   the polygon). This makes placement and queries stable at edges.
 * - `epsilon` is an absolute tolerance in world units for "on the boundary".
 * - Rings are expected to be closed; an unclosed ring is treated as if it
 *   were closed so that predicates never misbehave on unvalidated input.
 * @since 0.1.0
 */

import type { Geometry, LinearRing, PolygonGeometry } from "./types.js";
import { boundsOfPoints, distanceSquared, type Rect, type Vec2 } from "./vec.js";

export const DEFAULT_EPSILON = 1e-9;

/** All vertices of a geometry (polygon rings include the closing vertex). */
export function* verticesOf(g: Geometry): Generator<Vec2> {
  if (g.type === "Point") {
    yield g.coordinates;
  } else if (g.type === "LineString") {
    yield* g.coordinates;
  } else {
    for (const ring of g.coordinates) yield* ring;
  }
}

/** Bounding box; a point yields a zero-size rectangle. Null for empty geometries. */
export const boundsOfGeometry = (g: Geometry): Rect | null => boundsOfPoints(verticesOf(g));

/** Edges of a ring, closing it implicitly if the last vertex differs from the first. */
function* ringEdges(ring: LinearRing): Generator<readonly [Vec2, Vec2]> {
  const n = ring.length;
  if (n < 2) return;
  for (let i = 0; i < n - 1; i++) yield [ring[i]!, ring[i + 1]!];
  const first = ring[0]!;
  const last = ring[n - 1]!;
  if (first[0] !== last[0] || first[1] !== last[1]) yield [last, first];
}

function* segmentsOf(g: Geometry): Generator<readonly [Vec2, Vec2]> {
  if (g.type === "LineString") {
    const c = g.coordinates;
    for (let i = 0; i < c.length - 1; i++) yield [c[i]!, c[i + 1]!];
  } else if (g.type === "Polygon") {
    for (const ring of g.coordinates) yield* ringEdges(ring);
  }
}

/** Squared distance from p to the segment a–b. */
export function distanceSquaredToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return distanceSquared(p, a);
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = a[0] + t * dx - p[0];
  const qy = a[1] + t * dy - p[1];
  return qx * qx + qy * qy;
}

export const distanceToSegment = (p: Vec2, a: Vec2, b: Vec2): number => Math.sqrt(distanceSquaredToSegment(p, a, b));

export type RingPosition = "inside" | "outside" | "boundary";

/** Classifies a point against a single ring (crossing-number test, boundary first). */
export function classifyPointInRing(p: Vec2, ring: LinearRing, epsilon = DEFAULT_EPSILON): RingPosition {
  const eps2 = epsilon * epsilon;
  let inside = false;
  for (const [a, b] of ringEdges(ring)) {
    if (distanceSquaredToSegment(p, a, b) <= eps2) return "boundary";
    // Half-open rule on y avoids double counting at vertices.
    if (a[1] > p[1] !== b[1] > p[1]) {
      const xCross = a[0] + ((p[1] - a[1]) * (b[0] - a[0])) / (b[1] - a[1]);
      if (p[0] < xCross) inside = !inside;
    }
  }
  return inside ? "inside" : "outside";
}

/** Point in polygon with holes; boundaries (outer and holes) count as inside. */
export function pointInPolygon(p: Vec2, polygon: PolygonGeometry, epsilon = DEFAULT_EPSILON): boolean {
  const [outer, ...holes] = polygon.coordinates;
  if (!outer) return false;
  const pos = classifyPointInRing(p, outer, epsilon);
  if (pos === "outside") return false;
  if (pos === "boundary") return true;
  for (const hole of holes) {
    if (classifyPointInRing(p, hole, epsilon) === "inside") return false;
  }
  return true;
}

/** Distance from p to a geometry; 0 if p lies inside or on a polygon. */
export function distanceToGeometry(p: Vec2, g: Geometry): number {
  if (g.type === "Point") return Math.sqrt(distanceSquared(p, g.coordinates));
  if (g.type === "Polygon" && pointInPolygon(p, g, 0)) return 0;
  let best = Infinity;
  for (const [a, b] of segmentsOf(g)) {
    const d = distanceSquaredToSegment(p, a, b);
    if (d < best) best = d;
  }
  if (best === Infinity && g.type === "LineString" && g.coordinates.length === 1) {
    best = distanceSquared(p, g.coordinates[0]!);
  }
  return Math.sqrt(best);
}

const orient = (a: Vec2, b: Vec2, c: Vec2): number => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const sign = (v: number, eps: number): -1 | 0 | 1 => (v > eps ? 1 : v < -eps ? -1 : 0);
const onSegmentBox = (a: Vec2, b: Vec2, p: Vec2, eps: number): boolean =>
  Math.min(a[0], b[0]) - eps <= p[0] &&
  p[0] <= Math.max(a[0], b[0]) + eps &&
  Math.min(a[1], b[1]) - eps <= p[1] &&
  p[1] <= Math.max(a[1], b[1]) + eps;

/** True if segments p1–p2 and q1–q2 share at least one point (touching counts). */
export function segmentsIntersect(p1: Vec2, p2: Vec2, q1: Vec2, q2: Vec2, epsilon = DEFAULT_EPSILON): boolean {
  // Orientation tolerance scaled by segment lengths keeps the test unit-independent.
  const scaleP = Math.abs(p2[0] - p1[0]) + Math.abs(p2[1] - p1[1]);
  const scaleQ = Math.abs(q2[0] - q1[0]) + Math.abs(q2[1] - q1[1]);
  const d1 = sign(orient(q1, q2, p1), epsilon * scaleQ);
  const d2 = sign(orient(q1, q2, p2), epsilon * scaleQ);
  const d3 = sign(orient(p1, p2, q1), epsilon * scaleP);
  const d4 = sign(orient(p1, p2, q2), epsilon * scaleP);
  if (d1 * d2 < 0 && d3 * d4 < 0) return true;
  if (d1 === 0 && onSegmentBox(q1, q2, p1, epsilon)) return true;
  if (d2 === 0 && onSegmentBox(q1, q2, p2, epsilon)) return true;
  if (d3 === 0 && onSegmentBox(p1, p2, q1, epsilon)) return true;
  if (d4 === 0 && onSegmentBox(p1, p2, q2, epsilon)) return true;
  return false;
}

/** True if the segments cross in their interiors (touching or collinear overlap does not count). */
export function segmentsCrossProperly(p1: Vec2, p2: Vec2, q1: Vec2, q2: Vec2, epsilon = DEFAULT_EPSILON): boolean {
  const scaleP = Math.abs(p2[0] - p1[0]) + Math.abs(p2[1] - p1[1]);
  const scaleQ = Math.abs(q2[0] - q1[0]) + Math.abs(q2[1] - q1[1]);
  return (
    sign(orient(q1, q2, p1), epsilon * scaleQ) * sign(orient(q1, q2, p2), epsilon * scaleQ) < 0 &&
    sign(orient(p1, p2, q1), epsilon * scaleP) * sign(orient(p1, p2, q2), epsilon * scaleP) < 0
  );
}

export const rectToPolygon = (r: Rect): PolygonGeometry => ({
  type: "Polygon",
  coordinates: [
    [
      [r.x, r.y],
      [r.x + r.width, r.y],
      [r.x + r.width, r.y + r.height],
      [r.x, r.y + r.height],
      [r.x, r.y],
    ],
  ],
});

/** True if any part of `g` lies inside or on `polygon`. */
export function geometryIntersectsPolygon(g: Geometry, polygon: PolygonGeometry, epsilon = DEFAULT_EPSILON): boolean {
  for (const v of verticesOf(g)) if (pointInPolygon(v, polygon, epsilon)) return true;
  if (g.type === "Point") return false;
  for (const [a, b] of segmentsOf(g)) {
    for (const [c, d] of segmentsOf(polygon)) if (segmentsIntersect(a, b, c, d, epsilon)) return true;
  }
  // g is a polygon that may fully contain `polygon` without shared edges.
  if (g.type === "Polygon") {
    const probe = polygon.coordinates[0]?.[0];
    if (probe && pointInPolygon(probe, g, epsilon)) return true;
  }
  return false;
}

/**
 * True if `g` lies completely inside or on `polygon`. All vertices must be
 * inside and no edge of `g` may cross an edge of `polygon` properly. A segment
 * whose endpoints touch the boundary but that passes through a hole is caught
 * by additionally testing segment midpoints.
 */
export function geometryWithinPolygon(g: Geometry, polygon: PolygonGeometry, epsilon = DEFAULT_EPSILON): boolean {
  for (const v of verticesOf(g)) if (!pointInPolygon(v, polygon, epsilon)) return false;
  for (const [a, b] of segmentsOf(g)) {
    const mid: Vec2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (!pointInPolygon(mid, polygon, epsilon)) return false;
    for (const [c, d] of segmentsOf(polygon)) if (segmentsCrossProperly(a, b, c, d, epsilon)) return false;
  }
  return true;
}

export function geometryIntersectsRect(g: Geometry, r: Rect, epsilon = DEFAULT_EPSILON): boolean {
  return geometryIntersectsPolygon(g, rectToPolygon(r), epsilon);
}

/** True if any part of `g` is within `radius` of `center`. */
export const geometryIntersectsCircle = (g: Geometry, center: Vec2, radius: number): boolean =>
  distanceToGeometry(center, g) <= radius;

/** Signed area of a ring (shoelace). Positive = counter-clockwise in a y-up system. */
export function ringSignedArea(ring: LinearRing): number {
  let sum = 0;
  for (const [a, b] of ringEdges(ring)) sum += a[0] * b[1] - b[0] * a[1];
  return sum / 2;
}

/** Area of a polygon (outer minus holes). */
export function polygonArea(polygon: PolygonGeometry): number {
  const [outer, ...holes] = polygon.coordinates;
  if (!outer) return 0;
  let area = Math.abs(ringSignedArea(outer));
  for (const h of holes) area -= Math.abs(ringSignedArea(h));
  return area;
}

/** Total length of a line string. */
export function lineLength(coordinates: readonly Vec2[]): number {
  let total = 0;
  for (let i = 0; i < coordinates.length - 1; i++)
    total += Math.sqrt(distanceSquared(coordinates[i]!, coordinates[i + 1]!));
  return total;
}

/**
 * Centroid of the outer ring area (holes ignored). Falls back to the vertex
 * average for degenerate rings. Used e.g. as default label anchor.
 */
export function ringCentroid(ring: LinearRing): Vec2 {
  let a2 = 0;
  let cx = 0;
  let cy = 0;
  for (const [p, q] of ringEdges(ring)) {
    const c = p[0] * q[1] - q[0] * p[1];
    a2 += c;
    cx += (p[0] + q[0]) * c;
    cy += (p[1] + q[1]) * c;
  }
  if (Math.abs(a2) > 0) return [cx / (3 * a2), cy / (3 * a2)];
  const b = boundsOfPoints(ring);
  return b ? [b.x + b.width / 2, b.y + b.height / 2] : [0, 0];
}

export type GeometryIssueCode =
  "NON_FINITE_COORDINATE" | "TOO_FEW_POSITIONS" | "RING_NOT_CLOSED" | "RING_ZERO_AREA" | "RING_SELF_INTERSECTION";

export interface GeometryIssue {
  readonly code: GeometryIssueCode;
  readonly severity: "error" | "warning";
  /** JSON-pointer-like path inside the geometry, e.g. `/coordinates/0/3`. */
  readonly path: string;
  readonly message: string;
}

/**
 * Structural and topological checks that JSON Schema cannot express.
 * Self-intersection is a warning (rendering still works, area semantics may surprise).
 * O(n²) per ring; intended for validation, not per-frame use.
 */
export function checkGeometry(g: Geometry): GeometryIssue[] {
  const issues: GeometryIssue[] = [];
  const checkFinite = (p: Vec2, path: string) => {
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) {
      issues.push({ code: "NON_FINITE_COORDINATE", severity: "error", path, message: "Coordinate is NaN or infinite" });
    }
  };
  if (g.type === "Point") {
    checkFinite(g.coordinates, "/coordinates");
    return issues;
  }
  if (g.type === "LineString") {
    g.coordinates.forEach((p, i) => checkFinite(p, `/coordinates/${i}`));
    if (g.coordinates.length < 2) {
      issues.push({
        code: "TOO_FEW_POSITIONS",
        severity: "error",
        path: "/coordinates",
        message: "A line needs at least 2 positions",
      });
    }
    return issues;
  }
  if (g.coordinates.length === 0) {
    issues.push({
      code: "TOO_FEW_POSITIONS",
      severity: "error",
      path: "/coordinates",
      message: "A polygon needs an outer ring",
    });
  }
  g.coordinates.forEach((ring, r) => {
    const path = `/coordinates/${r}`;
    const before = issues.length;
    ring.forEach((p, i) => checkFinite(p, `${path}/${i}`));
    if (ring.length < 4) {
      issues.push({
        code: "TOO_FEW_POSITIONS",
        severity: "error",
        path,
        message: "A ring needs at least 4 positions (3 distinct + closing)",
      });
    }
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first && last && (first[0] !== last[0] || first[1] !== last[1])) {
      issues.push({
        code: "RING_NOT_CLOSED",
        severity: "error",
        path,
        message: "First and last position of a ring must be equal",
      });
    }
    if (issues.length > before) return;
    // Self-intersection first: the signed area of a bow tie cancels to 0 even
    // though the shape covers area, so the zero-area test only applies to simple rings.
    if (ringSelfIntersects(ring)) {
      issues.push({ code: "RING_SELF_INTERSECTION", severity: "warning", path, message: "Ring intersects itself" });
    } else if (ringSignedArea(ring) === 0) {
      issues.push({ code: "RING_ZERO_AREA", severity: "error", path, message: "Ring has zero area" });
    }
  });
  return issues;
}

function ringSelfIntersects(ring: LinearRing): boolean {
  const edges = [...ringEdges(ring)];
  const n = edges.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      // Neighbouring edges share a vertex by construction.
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;
      const [a, b] = edges[i]!;
      const [c, d] = edges[j]!;
      if (segmentsIntersect(a, b, c, d, 0)) return true;
    }
  }
  return false;
}
