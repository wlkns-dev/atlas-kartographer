/**
 * @module editor/edit/ops
 * Builders for the operations the editor tools emit (ADR-0007): new
 * objects, lines and areas (with default types for empty projects), ids,
 * layers, regions, background images, deleting and searching.
 * Pure functions: the store applies the result.
 * @since 0.5.0
 */

import type {
  Area,
  AreaTypeDefinition,
  Geometry,
  GeometryType,
  Layer,
  MapDefinition,
  MapObject,
  ObjectTypeDefinition,
  Operation,
  ProjectState,
  Rect,
  Region,
  Vec2,
} from "atlas-kartographer";
import { inRect, polygonOf } from "./geometry.js";

/** Lower-case id fragment from a name ("Neue Insel" → "neue-insel"). */
export function slugify(text: string, fallback = "item"): string {
  const slug = text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return /^[a-z]/.test(slug) ? slug : slug ? `${fallback}-${slug}` : fallback;
}

/** Every id used by maps, regions, layers, objects and areas of the project. */
export function usedIds(state: ProjectState): Set<string> {
  const ids = new Set<string>();
  for (const m of state.maps) {
    ids.add(m.id);
    for (const x of [...m.regions, ...m.layers, ...m.objects, ...m.areas]) ids.add(x.id);
  }
  return ids;
}

/** `base` or `base-2`, `base-3`, ... not yet in `taken`. */
export function uniqueId(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

export const mapById = (state: ProjectState, id: string): MapDefinition | undefined =>
  state.maps.find((m) => m.id === id);

function requireMap(state: ProjectState, id: string): MapDefinition {
  const map = mapById(state, id);
  if (!map) throw new Error(`Unknown map '${id}'`);
  return map;
}

/** Object types that allow a geometry type. */
export const objectTypesFor = (state: ProjectState, geometry: GeometryType): ObjectTypeDefinition[] =>
  (state.project.objectTypes ?? []).filter((t) => t.geometry.includes(geometry));

/** Default object types the editor creates when a project has none for a tool. */
const DEFAULT_TYPES: Record<GeometryType, { id: string; name: string }> = {
  Point: { id: "marker", name: "Marker" },
  LineString: { id: "line", name: "Linie" },
  Polygon: { id: "shape", name: "Fläche" },
};

/** Lowest layer by order (layers render bottom-up). */
export const sortedLayers = (map: MapDefinition): Layer[] => [...map.layers].sort((a, b) => a.order - b.order);

export interface CreateOptions {
  /** Type id; default: first matching type (created if none exists). */
  readonly type?: string;
  /** Layer for new objects; default: the type's default layer, else the top layer. */
  readonly layer?: string;
  readonly name?: string;
}

export interface Created {
  readonly id: string;
  readonly ops: Operation[];
}

/** Operations creating an object with the given geometry. */
export function createObject(
  state: ProjectState,
  mapId: string,
  geometry: Geometry,
  options: CreateOptions = {},
): Created {
  const map = requireMap(state, mapId);
  const ops: Operation[] = [];
  let type = options.type
    ? (state.project.objectTypes ?? []).find((t) => t.id === options.type)
    : objectTypesFor(state, geometry.type)[0];
  if (!type || !type.geometry.includes(geometry.type)) {
    if (options.type) throw new Error(`Object type '${options.type}' does not allow ${geometry.type}`);
    const taken = new Set((state.project.objectTypes ?? []).map((t) => t.id));
    const d = DEFAULT_TYPES[geometry.type];
    type = { id: uniqueId(d.id, taken), name: d.name, geometry: [geometry.type] };
    ops.push({ op: "objectType.upsert", value: type });
  }
  const layers = sortedLayers(map);
  const layer =
    (options.layer && map.layers.some((l) => l.id === options.layer) ? options.layer : undefined) ??
    (type.defaultLayer && map.layers.some((l) => l.id === type.defaultLayer) ? type.defaultLayer : undefined) ??
    layers[layers.length - 1]?.id;
  const id = uniqueId(slugify(options.name ?? type.id, type.id), usedIds(state));
  const count = map.objects.filter((o) => o.type === type.id).length + 1;
  const region =
    geometry.type === "Point" ? map.regions.find((r) => inRect(geometry.coordinates, r.bounds)) : undefined;
  const value: MapObject = {
    id,
    type: type.id,
    name: options.name ?? `${type.name} ${count}`,
    geometry,
    ...(layer ? { layer } : {}),
    ...(region ? { region: region.id } : {}),
  };
  ops.push({ op: "object.create", map: mapId, value });
  return { id, ops };
}

/** Operations creating an area from an open ring of points. */
export function createArea(
  state: ProjectState,
  mapId: string,
  points: readonly Vec2[],
  options: CreateOptions = {},
): Created {
  const map = requireMap(state, mapId);
  const ops: Operation[] = [];
  const types = state.project.areaTypes ?? [];
  let type: AreaTypeDefinition | undefined = options.type ? types.find((t) => t.id === options.type) : types[0];
  if (!type) {
    if (options.type) throw new Error(`Unknown area type '${options.type}'`);
    type = { id: "area", name: "Gebiet" };
    ops.push({ op: "areaType.upsert", value: type });
  }
  const id = uniqueId(slugify(options.name ?? type.id, type.id), usedIds(state));
  const count = map.areas.filter((a) => a.type === type.id).length + 1;
  const value: Area = { id, type: type.id, name: options.name ?? `${type.name} ${count}`, geometry: polygonOf(points) };
  ops.push({ op: "area.create", map: mapId, value });
  return { id, ops };
}

export type ItemKind = "object" | "area" | "region";

/** What an id refers to on a map. */
export function itemOf(
  map: MapDefinition,
  id: string,
): { kind: "object"; item: MapObject } | { kind: "area"; item: Area } | { kind: "region"; item: Region } | null {
  const object = map.objects.find((o) => o.id === id);
  if (object) return { kind: "object", item: object };
  const area = map.areas.find((a) => a.id === id);
  if (area) return { kind: "area", item: area };
  const region = map.regions.find((r) => r.id === id);
  return region ? { kind: "region", item: region } : null;
}

/** Operation removing an object, area or region; null for unknown ids. */
export function removeItem(map: MapDefinition, id: string): Operation | null {
  const found = itemOf(map, id);
  return found ? { op: `${found.kind}.remove`, map: map.id, id } : null;
}

/** Operation replacing the geometry of an object or area. */
export function setGeometry(map: MapDefinition, id: string, geometry: Geometry): Operation | null {
  const found = itemOf(map, id);
  if (found?.kind === "object") return { op: "object.update", map: map.id, id, set: { geometry } };
  if (found?.kind === "area" && geometry.type === "Polygon")
    return { op: "area.update", map: map.id, id, set: { geometry } };
  return null;
}

/** A new layer on top of the others. */
export function createLayer(state: ProjectState, mapId: string, name?: string): Created {
  const map = requireMap(state, mapId);
  const order = Math.max(-1, ...map.layers.map((l) => l.order)) + 1;
  const label = name ?? `Ebene ${map.layers.length + 1}`;
  const id = uniqueId(slugify(label, "layer"), usedIds(state));
  return { id, ops: [{ op: "layer.create", map: mapId, value: { id, name: label, order } }] };
}

/** Swaps a layer with its neighbour in render order (+1: up, -1: down); empty at the edge. */
export function moveLayer(map: MapDefinition, id: string, direction: 1 | -1): Operation[] {
  const layers = sortedLayers(map);
  const i = layers.findIndex((l) => l.id === id);
  const other = layers[i + direction];
  const self = layers[i];
  if (!self || !other) return [];
  const [a, b] = self.order === other.order ? [other.order + direction, other.order] : [other.order, self.order];
  return [
    { op: "layer.update", map: map.id, id: self.id, set: { order: a } },
    { op: "layer.update", map: map.id, id: other.id, set: { order: b } },
  ];
}

/** A new region; `extend` grows the map bounds to include it. */
export function createRegion(state: ProjectState, mapId: string, name: string, bounds: Rect, extend: boolean): Created {
  requireMap(state, mapId);
  const id = uniqueId(slugify(name, "region"), usedIds(state));
  return { id, ops: [{ op: "region.create", map: mapId, value: { id, name, bounds }, extendBounds: extend }] };
}

const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "svg"];

/** Project-relative path for an imported image ("assets/<slug>.<ext>"), unique among `taken`. */
export function assetPath(fileName: string, taken: Iterable<string>): string | null {
  const dot = fileName.lastIndexOf(".");
  const ext = dot > 0 ? fileName.slice(dot + 1).toLowerCase() : "";
  if (!IMAGE_EXTENSIONS.includes(ext)) return null;
  const used = new Set(taken);
  const base = slugify(fileName.slice(0, dot), "image");
  let path = `assets/${base}.${ext}`;
  for (let n = 2; used.has(path); n++) path = `assets/${base}-${n}.${ext}`;
  return path;
}

/** Sets a region's background image, stretched over the region bounds. */
export function setBackground(
  map: MapDefinition,
  regionId: string,
  asset: string,
  width: number,
  height: number,
): Operation {
  const region = map.regions.find((r) => r.id === regionId);
  if (!region) throw new Error(`Unknown region '${regionId}'`);
  return {
    op: "region.update",
    map: map.id,
    id: regionId,
    set: { background: { asset, width, height, placement: { type: "rect", bounds: region.bounds } } },
  };
}

export interface Filter {
  /** Text in name, id or type (case-insensitive). */
  readonly query?: string;
  /** Exact type id. */
  readonly type?: string;
}

/** Objects and areas matching a filter. */
export function filterItems(map: MapDefinition, filter: Filter): { objects: MapObject[]; areas: Area[] } {
  const q = filter.query?.trim().toLowerCase() ?? "";
  const match = (x: MapObject | Area) =>
    (!filter.type || x.type === filter.type) &&
    (!q || x.name.toLowerCase().includes(q) || x.id.toLowerCase().includes(q) || x.type.toLowerCase().includes(q));
  return { objects: map.objects.filter(match), areas: map.areas.filter(match) };
}
