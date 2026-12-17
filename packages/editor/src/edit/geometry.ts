/**
 * @module editor/edit/geometry
 * Pure geometry helpers for the editor tools: moving whole geometries,
 * editing vertices (polygon rings stay closed), rounding to a grid that
 * fits the map size and parsing/formatting coordinate text.
 * @since 0.5.0
 */

import type { Geometry, PolygonGeometry, Rect, Vec2 } from "atlas-kartographer";

/** Vertex address: ring 0 for points and lines. */
export interface VertexRef {
  readonly ring: number;
  readonly index: number;
}

/** Rounding step for coordinates: four significant digits of the larger map side (1000 → 0.1). */
export function gridStep(bounds: Rect): number {
  const size = Math.max(Math.abs(bounds.width), Math.abs(bounds.height), 1e-9);
  return 10 ** (Math.floor(Math.log10(size)) - 4);
}

/** Rounds to `step` without floating point noise. */
export function snap(v: number, step: number): number {
  const decimals = Math.max(0, -Math.floor(Math.log10(step)));
  return Number((Math.round(v / step) * step).toFixed(decimals));
}

export const snapPoint = (p: Vec2, step: number): Vec2 => [snap(p[0], step), snap(p[1], step)];

const mapRing = (ring: readonly Vec2[], f: (p: Vec2) => Vec2): Vec2[] => ring.map(f);

function mapPoints(g: Geometry, f: (p: Vec2) => Vec2): Geometry {
  if (g.type === "Point") return { type: "Point", coordinates: f(g.coordinates) };
  if (g.type === "LineString") return { type: "LineString", coordinates: mapRing(g.coordinates, f) };
  return { type: "Polygon", coordinates: g.coordinates.map((r) => mapRing(r, f)) };
}

/** Moves a geometry by (dx, dy), rounding to `step`. */
export function translateGeometry<G extends Geometry>(g: G, dx: number, dy: number, step: number): G {
  return mapPoints(g, ([x, y]) => [snap(x + dx, step), snap(y + dy, step)]) as G;
}

/** Editable vertices (the closing point of a polygon ring is not listed). */
export function vertices(g: Geometry): { ref: VertexRef; point: Vec2 }[] {
  if (g.type === "Point") return [{ ref: { ring: 0, index: 0 }, point: g.coordinates }];
  if (g.type === "LineString") return g.coordinates.map((point, index) => ({ ref: { ring: 0, index }, point }));
  return g.coordinates.flatMap((ring, r) =>
    ring.slice(0, -1).map((point, index) => ({ ref: { ring: r, index }, point })),
  );
}

/** Midpoints between neighbouring vertices: where a new vertex can be inserted (after `ref`). */
export function midpoints(g: Geometry): { ref: VertexRef; point: Vec2 }[] {
  const between = (a: Vec2, b: Vec2): Vec2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  if (g.type === "Point") return [];
  const rings = g.type === "LineString" ? [g.coordinates] : g.coordinates;
  return rings.flatMap((ring, r) =>
    ring.slice(0, -1).map((p, index) => ({ ref: { ring: r, index }, point: between(p, ring[index + 1]!) })),
  );
}

function editRing(
  g: Geometry,
  ring: number,
  edit: (points: Vec2[], closed: boolean) => Vec2[] | null,
): Geometry | null {
  if (g.type === "Point") return null;
  if (g.type === "LineString") {
    if (ring !== 0) return null;
    const pts = edit([...g.coordinates], false);
    return pts ? { type: "LineString", coordinates: pts } : null;
  }
  const source = g.coordinates[ring];
  if (!source) return null;
  // Edit the open ring, then close it again.
  const pts = edit(source.slice(0, -1), true);
  if (!pts) return null;
  const rings = g.coordinates.map((r, i) => (i === ring ? [...pts, pts[0]!] : r));
  return { type: "Polygon", coordinates: rings };
}

/** Moves one vertex; polygon rings stay closed. Null: no such vertex. */
export function moveVertex(g: Geometry, ref: VertexRef, to: Vec2): Geometry | null {
  if (g.type === "Point") return ref.ring === 0 && ref.index === 0 ? { type: "Point", coordinates: to } : null;
  return editRing(g, ref.ring, (pts) => {
    if (ref.index < 0 || ref.index >= pts.length) return null;
    pts[ref.index] = to;
    return pts;
  });
}

/** Inserts a vertex after `ref` (use with {@link midpoints}). */
export function insertVertex(g: Geometry, ref: VertexRef, at: Vec2): Geometry | null {
  return editRing(g, ref.ring, (pts, closed) => {
    if (ref.index < 0 || ref.index >= (closed ? pts.length : pts.length - 1)) return null;
    pts.splice(ref.index + 1, 0, at);
    return pts;
  });
}

/** Removes a vertex; refuses to go below 2 (line) or 3 (polygon) points. */
export function removeVertex(g: Geometry, ref: VertexRef): Geometry | null {
  return editRing(g, ref.ring, (pts, closed) => {
    if (ref.index < 0 || ref.index >= pts.length || pts.length <= (closed ? 3 : 2)) return null;
    pts.splice(ref.index, 1);
    return pts;
  });
}

/** Closed polygon from an open list of points. */
export function polygonOf(points: readonly Vec2[]): PolygonGeometry {
  return { type: "Polygon", coordinates: [[...points, points[0]!]] };
}

/** True if p lies within r (edges included). */
export const inRect = (p: Vec2, r: Rect): boolean =>
  p[0] >= r.x && p[0] <= r.x + r.width && p[1] >= r.y && p[1] <= r.y + r.height;

/** Coordinates as editable text: one "x, y" per line, rings separated by a blank line. */
export function formatPoints(g: Geometry): string {
  const line = (p: Vec2) => `${p[0]}, ${p[1]}`;
  if (g.type === "Point") return line(g.coordinates);
  if (g.type === "LineString") return g.coordinates.map(line).join("\n");
  return g.coordinates.map((ring) => ring.slice(0, -1).map(line).join("\n")).join("\n\n");
}

/** Parses {@link formatPoints} text back into a geometry of the same type; null if invalid. */
export function parsePoints(type: Geometry["type"], text: string): Geometry | null {
  const rings: Vec2[][] = [];
  for (const block of text.trim().split(/\n\s*\n/)) {
    const ring: Vec2[] = [];
    for (const raw of block.split("\n")) {
      const line = raw.trim();
      if (!line) continue;
      const m = /^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/.exec(line);
      if (!m) return null;
      ring.push([Number(m[1]), Number(m[2])]);
    }
    rings.push(ring);
  }
  if (type === "Point")
    return rings.length === 1 && rings[0]!.length === 1 ? { type, coordinates: rings[0]![0]! } : null;
  if (type === "LineString")
    return rings.length === 1 && rings[0]!.length >= 2 ? { type, coordinates: rings[0]! } : null;
  if (rings.some((r) => r.length < 3)) return null;
  return { type: "Polygon", coordinates: rings.map((r) => [...r, r[0]!]) };
}
