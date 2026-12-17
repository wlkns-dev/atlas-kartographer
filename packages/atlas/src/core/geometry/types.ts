/**
 * @module core/geometry/types
 * GeoJSON-shaped geometries without geographic meaning (ADR-0009).
 * Coordinates are world coordinates of the owning map.
 * @since 0.1.0
 */

import type { Vec2 } from "./vec.js";

export interface PointGeometry {
  readonly type: "Point";
  readonly coordinates: Vec2;
}

export interface LineStringGeometry {
  readonly type: "LineString";
  readonly coordinates: readonly Vec2[];
}

/** A closed ring: first and last position are equal, at least 4 positions. */
export type LinearRing = readonly Vec2[];

export interface PolygonGeometry {
  readonly type: "Polygon";
  /** First ring is the outer boundary, further rings are holes. */
  readonly coordinates: readonly LinearRing[];
}

export type Geometry = PointGeometry | LineStringGeometry | PolygonGeometry;
export type GeometryType = Geometry["type"];

export const GEOMETRY_TYPES: readonly GeometryType[] = ["Point", "LineString", "Polygon"];
