/**
 * @module runtime/query
 * Object queries and position placement on the merged view of one map
 * (API.md: ObjectQuery, PlacementConstraints). Pure functions over a
 * MapDefinition; deterministic with a given RandomSource (ADR-0010):
 * exactly two draws per candidate.
 * @since 0.3.0
 */

import { AtlasError } from "../core/errors.js";
import { randomFloat, type RandomSource } from "../core/random.js";
import {
  boundsOfGeometry,
  distanceToGeometry,
  geometryIntersectsCircle,
  geometryIntersectsPolygon,
  geometryWithinPolygon,
  pointInPolygon,
  rectToPolygon,
  verticesOf,
} from "../core/geometry/algorithms.js";
import {
  distance,
  isFiniteVec,
  isValidRect,
  rectContains,
  rectIntersection,
  rectUnion,
  type Rect,
  type Vec2,
} from "../core/geometry/vec.js";
import type { Geometry, PolygonGeometry } from "../core/geometry/types.js";
import type { Area, MapDefinition, MapObject, ObjectTypeDefinition } from "../core/model/types.js";

// ---------------------------------------------------------------------------
// types

export type OriginFilter = "static" | "dynamic" | "any";

export type QueryWithin =
  | { readonly circle: { readonly center: Vec2; readonly radius: number } }
  | { readonly area: string }
  | { readonly areaType: string }
  | { readonly bbox: Rect }
  | { readonly polygon: readonly Vec2[] };

export interface ObjectQuery {
  readonly types?: readonly string[];
  /** Effective layer: `object.layer`, else the type's `defaultLayer`. */
  readonly layers?: readonly string[];
  /** `object.region` if set, otherwise the geometry must touch the region bounds. */
  readonly regions?: readonly string[];
  readonly origin?: OriginFilter;
  /** Effective visibility: object visible and its layer visible. */
  readonly visible?: boolean;
  readonly within?: QueryWithin;
  /** `intersects` (default): any part inside. `contains`: completely inside. */
  readonly mode?: "intersects" | "contains";
  /** Case-insensitive substring of name or id. */
  readonly text?: string;
  /** `id` (default) or `distance` (needs `within.circle`; ties by id). */
  readonly sort?: "id" | "distance";
  readonly limit?: number;
}

export interface DistanceConstraint {
  readonly point: Vec2;
  readonly distance: number;
}

export interface PlacementConstraints {
  /** Default: map bounds. Always clipped to the map bounds. */
  readonly bounds?: Rect;
  readonly regions?: readonly string[];
  readonly inAreas?: readonly string[];
  readonly inAreaTypes?: readonly string[];
  readonly notInAreas?: readonly string[];
  readonly notInAreaTypes?: readonly string[];
  readonly minDistanceToObjects?: {
    readonly distance: number;
    readonly types?: readonly string[];
    readonly origin?: OriginFilter;
  };
  readonly minDistanceTo?: readonly DistanceConstraint[];
  readonly maxDistanceTo?: readonly DistanceConstraint[];
  /** API only (not CLI/MCP). */
  readonly predicate?: (p: Vec2) => boolean;
}

/** Constraint names in evaluation order (also the keys of `rejectedBy`). */
export const PLACEMENT_CONSTRAINTS = [
  "bounds",
  "regions",
  "inAreas",
  "inAreaTypes",
  "notInAreas",
  "notInAreaTypes",
  "minDistanceTo",
  "maxDistanceTo",
  "minDistanceToObjects",
  "minSpacing",
  "predicate",
] as const;
export type PlacementConstraintName = (typeof PLACEMENT_CONSTRAINTS)[number];

export interface PositionCheck {
  readonly valid: boolean;
  readonly checks: readonly {
    readonly constraint: PlacementConstraintName;
    readonly ok: boolean;
    readonly detail?: unknown;
  }[];
}

export type PlacementResult =
  | { readonly ok: true; readonly position: Vec2; readonly attempts: number }
  | {
      readonly ok: false;
      readonly error: "ATLAS_PLACEMENT_EXHAUSTED";
      readonly attempts: number;
      readonly rejectedBy: Readonly<Record<string, number>>;
    };

export interface PlacementOptions {
  readonly random?: RandomSource;
  /** Candidates per position. Default 1000. */
  readonly maxAttempts?: number;
}

export interface PlaceManyOptions extends PlacementOptions {
  /** Minimum distance between the placed positions. Default: `minDistanceToObjects.distance` or 0. */
  readonly minSpacing?: number;
}

/** What the query and placement functions need besides the map. */
export interface QueryContext {
  readonly map: MapDefinition;
  readonly objectTypes: readonly ObjectTypeDefinition[];
  /** Area type ids known to the project, or undefined if no project is loaded. */
  readonly areaTypes: readonly string[] | undefined;
  readonly isDynamic: (id: string) => boolean;
}

export const DEFAULT_MAX_ATTEMPTS = 1000;

// ---------------------------------------------------------------------------
// helpers

const invalid = (message: string, details?: Record<string, unknown>) =>
  new AtlasError("ATLAS_ARGUMENT_INVALID", message, details ? { details } : {});

const unknownRef = (what: string, id: string, map: string) =>
  new AtlasError("ATLAS_REF_UNKNOWN", `Unknown ${what} '${id}' on map '${map}'`, { details: { map, id } });

const isNonNegative = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;

function checkPoint(p: unknown, name: string): asserts p is Vec2 {
  if (!Array.isArray(p) || p.length !== 2 || !isFiniteVec(p as unknown as Vec2)) {
    throw invalid(`${name} must be a finite [x, y] point`, { value: p });
  }
}

function checkRect(r: unknown, name: string): asserts r is Rect {
  const rect = r as Rect;
  if (!r || typeof r !== "object" || !isValidRect(rect))
    throw invalid(`${name} must be a rectangle with positive size`, { value: r });
}

function checkStrings(v: unknown, name: string): asserts v is readonly string[] | undefined {
  if (v !== undefined && !(Array.isArray(v) && v.every((x) => typeof x === "string"))) {
    throw invalid(`${name} must be a list of ids`, { value: v });
  }
}

function checkDistances(v: unknown, name: string): asserts v is readonly DistanceConstraint[] | undefined {
  if (v === undefined) return;
  if (!Array.isArray(v)) throw invalid(`${name} must be a list of { point, distance }`, { value: v });
  for (const c of v as DistanceConstraint[]) {
    checkPoint(c?.point, `${name}[].point`);
    if (!isNonNegative(c.distance)) throw invalid(`${name}[].distance must be a non-negative number`, { value: c });
  }
}

function checkOrigin(v: unknown): asserts v is OriginFilter | undefined {
  if (v !== undefined && v !== "static" && v !== "dynamic" && v !== "any") {
    throw invalid("origin must be 'static', 'dynamic' or 'any'", { value: v });
  }
}

const areaById = (c: QueryContext, id: string): Area => {
  const a = c.map.areas.find((x) => x.id === id);
  if (!a) throw unknownRef("area", id, c.map.id);
  return a;
};

const areasOfTypes = (c: QueryContext, types: readonly string[]): Area[] => {
  if (c.areaTypes) for (const t of types) if (!c.areaTypes.includes(t)) throw unknownRef("area type", t, c.map.id);
  return c.map.areas.filter((a) => types.includes(a.type));
};

const regionBounds = (c: QueryContext, ids: readonly string[]): Rect[] =>
  ids.map((id) => {
    const r = c.map.regions.find((x) => x.id === id);
    if (!r) throw unknownRef("region", id, c.map.id);
    return r.bounds;
  });

const matchesOrigin = (c: QueryContext, o: MapObject, origin: OriginFilter | undefined): boolean =>
  !origin || origin === "any" || (origin === "dynamic") === c.isDynamic(o.id);

const closeRing = (ring: readonly Vec2[]): Vec2[] => {
  const first = ring[0]!;
  const last = ring[ring.length - 1]!;
  return first[0] === last[0] && first[1] === last[1] ? [...ring] : [...ring, first];
};

// ---------------------------------------------------------------------------
// query

type Within = { test: (g: Geometry) => boolean; center?: Vec2 };

function compileWithin(c: QueryContext, w: QueryWithin, mode: "intersects" | "contains"): Within {
  const contains = mode === "contains";
  const inPolygons = (polys: readonly PolygonGeometry[]) => (g: Geometry) =>
    polys.some((p) => (contains ? geometryWithinPolygon(g, p) : geometryIntersectsPolygon(g, p)));
  if ("circle" in w) {
    const { center, radius } = w.circle ?? ({} as never);
    checkPoint(center, "within.circle.center");
    if (!isNonNegative(radius)) throw invalid("within.circle.radius must be a non-negative number", { radius });
    return {
      center,
      // A circle is convex: a geometry lies inside if all its vertices do.
      test: contains
        ? (g) => [...verticesOf(g)].every((v) => distance(v, center) <= radius)
        : (g) => geometryIntersectsCircle(g, center, radius),
    };
  }
  if ("area" in w) return { test: inPolygons([areaById(c, w.area).geometry]) };
  if ("areaType" in w) return { test: inPolygons(areasOfTypes(c, [w.areaType]).map((a) => a.geometry)) };
  if ("bbox" in w) {
    checkRect(w.bbox, "within.bbox");
    const box = w.bbox;
    return {
      test: contains
        ? (g) => [...verticesOf(g)].every((v) => rectContains(box, v))
        : (g) => geometryIntersectsPolygon(g, rectToPolygon(box)),
    };
  }
  if ("polygon" in w) {
    const ring = w.polygon;
    if (!Array.isArray(ring) || ring.length < 3) throw invalid("within.polygon needs at least 3 points");
    ring.forEach((p, i) => checkPoint(p, `within.polygon[${i}]`));
    return { test: inPolygons([{ type: "Polygon", coordinates: [closeRing(ring)] }]) };
  }
  throw invalid("within must have one of circle, area, areaType, bbox, polygon", { within: w });
}

/** Runs an ObjectQuery over the merged objects of a map. Throws on bad input or unknown references. */
export function queryObjects(c: QueryContext, q: ObjectQuery = {}): MapObject[] {
  if (!q || typeof q !== "object") throw invalid("Query must be an object");
  checkStrings(q.types, "types");
  checkStrings(q.layers, "layers");
  checkStrings(q.regions, "regions");
  checkOrigin(q.origin);
  if (q.mode !== undefined && q.mode !== "intersects" && q.mode !== "contains") {
    throw invalid("mode must be 'intersects' or 'contains'", { mode: q.mode });
  }
  if (q.sort !== undefined && q.sort !== "id" && q.sort !== "distance") {
    throw invalid("sort must be 'id' or 'distance'", { sort: q.sort });
  }
  if (q.limit !== undefined && !(Number.isInteger(q.limit) && q.limit >= 0)) {
    throw invalid("limit must be a non-negative integer", { limit: q.limit });
  }
  if (q.text !== undefined && typeof q.text !== "string") throw invalid("text must be a string");

  const within = q.within ? compileWithin(c, q.within, q.mode ?? "intersects") : undefined;
  if (q.sort === "distance" && !within?.center) {
    throw invalid("sort 'distance' needs within.circle", { sort: q.sort });
  }
  const regions = q.regions ? new Set(q.regions) : undefined;
  const regionRects = q.regions ? regionBounds(c, q.regions) : [];
  const types = q.types ? new Set(q.types) : undefined;
  const layers = q.layers ? new Set(q.layers) : undefined;
  const defaultLayer = new Map(c.objectTypes.map((t) => [t.id, t.defaultLayer]));
  const layerVisible = new Map(c.map.layers.map((l) => [l.id, l.visible !== false]));
  const text = q.text?.toLowerCase();

  const out = c.map.objects.filter((o) => {
    if (types && !types.has(o.type)) return false;
    const layer = o.layer ?? defaultLayer.get(o.type);
    if (layers && (layer === undefined || !layers.has(layer))) return false;
    if (!matchesOrigin(c, o, q.origin)) return false;
    if (q.visible !== undefined) {
      const visible = o.visible !== false && (layer === undefined || layerVisible.get(layer) !== false);
      if (visible !== q.visible) return false;
    }
    if (text && !o.id.toLowerCase().includes(text) && !o.name.toLowerCase().includes(text)) return false;
    if (regions) {
      if (
        o.region !== undefined
          ? !regions.has(o.region)
          : !regionRects.some((r) => geometryIntersectsPolygon(o.geometry, rectToPolygon(r)))
      ) {
        return false;
      }
    }
    return !within || within.test(o.geometry);
  });

  const byId = (a: MapObject, b: MapObject) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  if (q.sort === "distance") {
    const center = within!.center!;
    const d = new Map(out.map((o) => [o.id, distanceToGeometry(center, o.geometry)]));
    out.sort((a, b) => d.get(a.id)! - d.get(b.id)! || byId(a, b));
  } else {
    out.sort(byId);
  }
  return q.limit !== undefined ? out.slice(0, q.limit) : out;
}

// ---------------------------------------------------------------------------
// placement

interface CompiledConstraint {
  readonly name: PlacementConstraintName;
  readonly test: (p: Vec2) => { ok: boolean; detail?: unknown };
}

interface CompiledPlacement {
  readonly constraints: CompiledConstraint[];
  /** Rectangle candidates are drawn from; null if empty. */
  readonly sampling: Rect | null;
}

function compilePlacement(
  c: QueryContext,
  k: PlacementConstraints,
  spacing?: { points: Vec2[]; distance: number },
): CompiledPlacement {
  if (!k || typeof k !== "object") throw invalid("Constraints must be an object");
  for (const key of ["regions", "inAreas", "inAreaTypes", "notInAreas", "notInAreaTypes"] as const)
    checkStrings(k[key], key);
  checkDistances(k.minDistanceTo, "minDistanceTo");
  checkDistances(k.maxDistanceTo, "maxDistanceTo");
  if (k.bounds !== undefined) checkRect(k.bounds, "bounds");
  if (k.predicate !== undefined && typeof k.predicate !== "function") throw invalid("predicate must be a function");
  const mdo = k.minDistanceToObjects;
  if (mdo !== undefined) {
    if (!mdo || !isNonNegative(mdo.distance))
      throw invalid("minDistanceToObjects.distance must be a non-negative number");
    checkStrings(mdo.types, "minDistanceToObjects.types");
    checkOrigin(mdo.origin);
  }

  const constraints: CompiledConstraint[] = [];
  const bounds = k.bounds ? rectIntersection(k.bounds, c.map.bounds) : c.map.bounds;
  constraints.push({ name: "bounds", test: (p) => ({ ok: !!bounds && rectContains(bounds, p) }) });
  let sampling: Rect | null = bounds;
  const clip = (r: Rect | null) => {
    sampling = sampling && r ? rectIntersection(sampling, r) : null;
  };
  const unionOf = (rects: readonly (Rect | null)[]) =>
    rects.reduce<Rect | null>((acc, r) => (!r ? acc : acc ? rectUnion(acc, r) : r), null);
  const inside = (areas: readonly Area[]) => (p: Vec2) => {
    const hit = areas.find((a) => pointInPolygon(p, a.geometry));
    return hit ? { ok: true, detail: hit.id } : { ok: false };
  };
  const outside = (areas: readonly Area[]) => (p: Vec2) => {
    const hit = areas.find((a) => pointInPolygon(p, a.geometry));
    return hit ? { ok: false, detail: hit.id } : { ok: true };
  };

  if (k.regions) {
    const rects = regionBounds(c, k.regions);
    clip(unionOf(rects));
    constraints.push({ name: "regions", test: (p) => ({ ok: rects.some((r) => rectContains(r, p)) }) });
  }
  if (k.inAreas) {
    const areas = k.inAreas.map((id) => areaById(c, id));
    clip(unionOf(areas.map((a) => boundsOfGeometry(a.geometry))));
    constraints.push({ name: "inAreas", test: inside(areas) });
  }
  if (k.inAreaTypes) {
    const areas = areasOfTypes(c, k.inAreaTypes);
    clip(unionOf(areas.map((a) => boundsOfGeometry(a.geometry))));
    constraints.push({ name: "inAreaTypes", test: inside(areas) });
  }
  if (k.notInAreas) constraints.push({ name: "notInAreas", test: outside(k.notInAreas.map((id) => areaById(c, id))) });
  if (k.notInAreaTypes) constraints.push({ name: "notInAreaTypes", test: outside(areasOfTypes(c, k.notInAreaTypes)) });
  if (k.minDistanceTo?.length) {
    const list = k.minDistanceTo;
    constraints.push({
      name: "minDistanceTo",
      test: (p) => {
        const d = Math.min(...list.map((x) => distance(p, x.point) - x.distance));
        return { ok: d >= 0, detail: d };
      },
    });
  }
  if (k.maxDistanceTo?.length) {
    const list = k.maxDistanceTo;
    for (const x of list) {
      clip({ x: x.point[0] - x.distance, y: x.point[1] - x.distance, width: 2 * x.distance, height: 2 * x.distance });
    }
    constraints.push({
      name: "maxDistanceTo",
      test: (p) => ({ ok: list.every((x) => distance(p, x.point) <= x.distance) }),
    });
  }
  if (mdo) {
    const types = mdo.types ? new Set(mdo.types) : undefined;
    const objects = c.map.objects.filter((o) => (!types || types.has(o.type)) && matchesOrigin(c, o, mdo.origin));
    constraints.push({
      name: "minDistanceToObjects",
      test: (p) => {
        for (const o of objects) {
          const d = distanceToGeometry(p, o.geometry);
          if (d < mdo.distance) return { ok: false, detail: { id: o.id, distance: d } };
        }
        return { ok: true };
      },
    });
  }
  if (spacing && spacing.distance > 0) {
    constraints.push({
      name: "minSpacing",
      test: (p) => ({ ok: spacing.points.every((q) => distance(p, q) >= spacing.distance) }),
    });
  }
  if (k.predicate) {
    const fn = k.predicate;
    constraints.push({ name: "predicate", test: (p) => ({ ok: fn(p) === true }) });
  }
  return { constraints, sampling };
}

/** Checks one position against all constraints (no short-circuit). */
export function validatePosition(c: QueryContext, p: Vec2, k: PlacementConstraints = {}): PositionCheck {
  checkPoint(p, "position");
  const { constraints } = compilePlacement(c, k);
  const checks = constraints.map((x) => {
    const r = x.test(p);
    return r.detail !== undefined
      ? { constraint: x.name, ok: r.ok, detail: r.detail }
      : { constraint: x.name, ok: r.ok };
  });
  return { valid: checks.every((x) => x.ok), checks };
}

function maxAttemptsOf(o: PlacementOptions): number {
  const n = o.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  if (!(Number.isInteger(n) && n > 0)) throw invalid("maxAttempts must be a positive integer", { maxAttempts: n });
  return n;
}

function sample(compiled: CompiledPlacement, random: RandomSource, maxAttempts: number): PlacementResult {
  const rejectedBy: Record<string, number> = {};
  const { sampling: r, constraints } = compiled;
  if (!r) return { ok: false, error: "ATLAS_PLACEMENT_EXHAUSTED", attempts: 0, rejectedBy: { samplingArea: 1 } };
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const p: Vec2 = [randomFloat(random, r.x, r.x + r.width), randomFloat(random, r.y, r.y + r.height)];
    const failed = constraints.find((x) => !x.test(p).ok);
    if (!failed) return { ok: true, position: p, attempts: attempt };
    rejectedBy[failed.name] = (rejectedBy[failed.name] ?? 0) + 1;
  }
  return { ok: false, error: "ATLAS_PLACEMENT_EXHAUSTED", attempts: maxAttempts, rejectedBy };
}

/**
 * Rejection sampling inside the intersection of bounds, regions and the
 * bounding boxes of `inAreas`/`inAreaTypes`/`maxDistanceTo`. Two draws per
 * candidate (x, then y). Never throws for exhausted placement.
 */
export function randomPosition(
  c: QueryContext,
  k: PlacementConstraints,
  random: RandomSource,
  o: PlacementOptions = {},
): PlacementResult {
  const maxAttempts = maxAttemptsOf(o);
  return sample(compilePlacement(c, k), o.random ?? random, maxAttempts);
}

/**
 * `n` positions that also keep `minSpacing` to each other. Stops after the
 * first exhausted position, which is then the last entry.
 */
export function randomPositions(
  c: QueryContext,
  n: number,
  k: PlacementConstraints,
  random: RandomSource,
  o: PlaceManyOptions = {},
): PlacementResult[] {
  if (!(Number.isInteger(n) && n >= 0)) throw invalid("n must be a non-negative integer", { n });
  const maxAttempts = maxAttemptsOf(o);
  const minSpacing = o.minSpacing ?? k?.minDistanceToObjects?.distance ?? 0;
  if (!isNonNegative(minSpacing)) throw invalid("minSpacing must be a non-negative number", { minSpacing });
  const spacing = { points: [] as Vec2[], distance: minSpacing };
  const compiled = compilePlacement(c, k, spacing);
  const source = o.random ?? random;
  const out: PlacementResult[] = [];
  for (let i = 0; i < n; i++) {
    const r = sample(compiled, source, maxAttempts);
    out.push(r);
    if (!r.ok) break;
    spacing.points.push(r.position);
  }
  return out;
}
