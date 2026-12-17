/**
 * @module core/model/validate
 * Structural (shape) and semantic validation of Atlas documents.
 * Semantic checks run only on structurally valid documents so that they can
 * rely on the types. Validation never throws for bad data.
 *
 * Id scopes: map ids are unique per project; region, layer, object and area
 * ids are unique per map (ADR-0009, addendum 2026-12-17).
 * @since 0.1.0
 */

import { createImageTransform } from "../coords/placement.js";
import { isAtlasError } from "../errors.js";
import { boundsOfGeometry, checkGeometry } from "../geometry/algorithms.js";
import type { Geometry } from "../geometry/types.js";
import type { Rect } from "../geometry/vec.js";
import type { Diagnostic } from "./diagnostics.js";
import { DEFS, DOCUMENT_SHAPES, type DocumentKind } from "./formats.js";
import { pointerSegment, validateShape } from "./shape.js";
import type { MapDefinition, MapObject, ProjectDefinition, ProjectState, RuntimeState, StyleRef } from "./types.js";

type Context = { file?: string; map?: string };
type Push = (d: Omit<Diagnostic, "file" | "map">) => void;

function collector(ctx: Context): { list: Diagnostic[]; push: Push } {
  const list: Diagnostic[] = [];
  const push: Push = (d) =>
    list.push({
      ...d,
      ...(ctx.file !== undefined ? { file: ctx.file } : {}),
      ...(ctx.map !== undefined ? { map: ctx.map } : {}),
    });
  return { list, push };
}

/** Structural validation of one document against its published format. */
export function validateDocument(kind: DocumentKind, value: unknown, ctx: Context = {}): Diagnostic[] {
  const { list, push } = collector(ctx);
  for (const issue of validateShape(DOCUMENT_SHAPES[kind], value, DEFS)) {
    push({
      severity: "error",
      code: "ATLAS_SCHEMA_INVALID",
      message: issue.message,
      path: issue.path,
      ...(issue.hint !== undefined ? { hint: issue.hint } : {}),
    });
  }
  return list;
}

export interface ValidateOptions {
  /** Called for every referenced asset path; return false if the file is missing. */
  readonly assetExists?: (path: string) => boolean;
}

/** Validates a project definition together with all loaded maps. */
export function validateProject(state: ProjectState, options: ValidateOptions = {}): Diagnostic[] {
  const out: Diagnostic[] = [];
  const projectDiagnostics = validateDocument("project", state.project, { file: "atlas.project.json" });
  out.push(...projectDiagnostics);
  const projectOk = projectDiagnostics.length === 0;
  const project = projectOk ? state.project : undefined;
  if (project) out.push(...checkProject(project, options));

  const { list, push } = collector({ file: "atlas.project.json" });
  const loaded = new Map<string, MapDefinition>();
  state.maps.forEach((m, i) => {
    const id = (m as { id?: unknown }).id;
    if (typeof id !== "string") return;
    if (loaded.has(id)) {
      push({
        severity: "error",
        code: "ATLAS_ID_DUPLICATE",
        message: `Map '${id}' is loaded twice`,
        path: `/maps/${i}`,
        id,
      });
    } else {
      loaded.set(id, m);
    }
  });
  if (project) {
    project.maps.forEach((ref, i) => {
      if (!loaded.has(ref.id)) {
        push({
          severity: "error",
          code: "ATLAS_REF_UNKNOWN",
          message: `Map '${ref.id}' is listed in the project but was not loaded`,
          path: `/maps/${i}`,
          id: ref.id,
          hint: `Check that '${ref.file}' exists and contains a map with id '${ref.id}'.`,
        });
      }
    });
    for (const id of loaded.keys()) {
      if (!project.maps.some((r) => r.id === id)) {
        push({
          severity: "warning",
          code: "ATLAS_MAP_UNREFERENCED",
          message: `Map '${id}' is loaded but not listed in the project`,
          path: "/maps",
          id,
        });
      }
    }
  }
  out.push(...list);

  for (const m of loaded.values()) {
    const file = project?.maps.find((r) => r.id === m.id)?.file;
    out.push(
      ...validateMap(m, { ...(project ? { project } : {}), maps: loaded, ...(file ? { file } : {}), ...options }),
    );
  }
  return out;
}

function checkProject(project: ProjectDefinition, options: ValidateOptions): Diagnostic[] {
  const { list, push } = collector({ file: "atlas.project.json" });
  duplicates(project.maps, "/maps", "map", push);
  duplicates(
    project.maps.map((m) => ({ id: m.file })),
    "/maps",
    "map file",
    push,
  );
  duplicates(project.objectTypes ?? [], "/objectTypes", "object type", push);
  duplicates(project.areaTypes ?? [], "/areaTypes", "area type", push);
  (project.objectTypes ?? []).forEach((t, i) =>
    checkStyleRef(t.style, project, `/objectTypes/${i}/style`, push, options),
  );
  (project.areaTypes ?? []).forEach((t, i) => checkStyleRef(t.style, project, `/areaTypes/${i}/style`, push, options));
  for (const [name, style] of Object.entries(project.styles ?? {})) {
    checkStyleRef(style, project, `/styles/${pointerSegment(name)}`, push, options);
  }
  return list;
}

export interface ValidateMapContext extends ValidateOptions {
  readonly project?: ProjectDefinition;
  /** All loaded maps by id, for link and parent checks. */
  readonly maps?: ReadonlyMap<string, MapDefinition>;
  readonly file?: string;
}

/** Validates one map; project-dependent checks run only if `project` is given. */
export function validateMap(map: MapDefinition, ctx: ValidateMapContext = {}): Diagnostic[] {
  const mapId = typeof (map as { id?: unknown }).id === "string" ? map.id : undefined;
  const base: Context = { ...(ctx.file ? { file: ctx.file } : {}), ...(mapId ? { map: mapId } : {}) };
  const structural = validateDocument("map", map, base);
  if (structural.length > 0) return structural;

  const { list, push } = collector(base);
  const { project } = ctx;
  duplicates(map.regions, "/regions", "region", push);
  duplicates(map.layers, "/layers", "layer", push);
  duplicates(map.objects, "/objects", "object", push);
  duplicates(map.areas, "/areas", "area", push);

  map.regions.forEach((region, i) => {
    const bg = region.background;
    if (!bg) return;
    const path = `/regions/${i}/background`;
    try {
      createImageTransform(bg);
    } catch (e) {
      if (!isAtlasError(e)) throw e;
      push({
        severity: "error",
        code: e.code,
        message: e.message,
        path: `${path}/placement`,
        id: region.id,
        ...(e.hint ? { hint: e.hint } : {}),
      });
    }
    checkAsset(bg.asset, `${path}/asset`, region.id, push, ctx);
  });

  const regionIds = new Set(map.regions.map((r) => r.id));
  const layerIds = new Set(map.layers.map((l) => l.id));
  const objectTypes = new Map((project?.objectTypes ?? []).map((t) => [t.id, t]));
  const areaTypes = new Set((project?.areaTypes ?? []).map((t) => t.id));

  map.objects.forEach((o, i) => {
    const path = `/objects/${i}`;
    checkObjectSemantics(o, path, { map, project, regionIds, layerIds, objectTypes, maps: ctx.maps }, push, ctx);
  });

  map.areas.forEach((a, i) => {
    const path = `/areas/${i}`;
    if (project && !areaTypes.has(a.type)) {
      push(unknownRef(`area type '${a.type}'`, `${path}/type`, a.id, [...areaTypes]));
    }
    if (project) checkStyleRef(a.style, project, `${path}/style`, push, ctx);
    checkGeometryDiagnostics(a.geometry, `${path}/geometry`, a.id, push);
    checkBounds(a.geometry, map.bounds, `${path}/geometry`, a.id, push);
  });

  if (map.parent && ctx.maps) {
    const parent = ctx.maps.get(map.parent.map);
    if (!parent) {
      push(unknownRef(`parent map '${map.parent.map}'`, "/parent/map", map.id, [...ctx.maps.keys()]));
    } else if (map.parent.object && !parent.objects.some((o) => o.id === map.parent!.object)) {
      push(unknownRef(`object '${map.parent.object}' in parent map '${parent.id}'`, "/parent/object", map.id, []));
    }
  }
  return list;
}

interface ObjectContext {
  map: MapDefinition;
  project: ProjectDefinition | undefined;
  regionIds: ReadonlySet<string>;
  layerIds: ReadonlySet<string>;
  objectTypes: ReadonlyMap<string, NonNullable<ProjectDefinition["objectTypes"]>[number]>;
  maps: ReadonlyMap<string, MapDefinition> | undefined;
}

function checkObjectSemantics(
  o: MapObject,
  path: string,
  c: ObjectContext,
  push: Push,
  options: ValidateOptions,
): void {
  const type = c.objectTypes.get(o.type);
  if (c.project && !type) {
    push(unknownRef(`object type '${o.type}'`, `${path}/type`, o.id, [...c.objectTypes.keys()]));
  }
  if (type && !type.geometry.includes(o.geometry.type)) {
    push({
      severity: "error",
      code: "ATLAS_GEOMETRY_TYPE_NOT_ALLOWED",
      message: `Object type '${type.id}' does not allow ${o.geometry.type} geometry`,
      path: `${path}/geometry/type`,
      id: o.id,
      hint: `Allowed: ${type.geometry.join(", ")}.`,
    });
  }
  if (o.layer !== undefined) {
    if (!c.layerIds.has(o.layer)) push(unknownRef(`layer '${o.layer}'`, `${path}/layer`, o.id, [...c.layerIds]));
  } else if (type?.defaultLayer !== undefined && !c.layerIds.has(type.defaultLayer)) {
    push(
      unknownRef(
        `default layer '${type.defaultLayer}' of type '${type.id}'`,
        `${path}`,
        o.id,
        [...c.layerIds],
        "Set 'layer' explicitly or add the layer to the map.",
      ),
    );
  }
  if (o.region !== undefined && !c.regionIds.has(o.region)) {
    push(unknownRef(`region '${o.region}'`, `${path}/region`, o.id, [...c.regionIds]));
  }
  if (c.project) checkStyleRef(o.style, c.project, `${path}/style`, push, options);
  checkGeometryDiagnostics(o.geometry, `${path}/geometry`, o.id, push);
  checkBounds(o.geometry, c.map.bounds, `${path}/geometry`, o.id, push);
  (o.links ?? []).forEach((link, j) => {
    const lp = `${path}/links/${j}`;
    const targetId = link.map ?? c.map.id;
    const target = targetId === c.map.id ? c.map : c.maps?.get(targetId);
    if (!target) {
      if (c.maps || c.project) {
        const known = c.maps ? [...c.maps.keys()] : (c.project?.maps.map((m) => m.id) ?? []);
        if (!known.includes(targetId)) push(unknownRef(`map '${targetId}'`, `${lp}/map`, o.id, known));
      }
      return;
    }
    if (link.object !== undefined && !target.objects.some((x) => x.id === link.object)) {
      push(unknownRef(`object '${link.object}' in map '${target.id}'`, `${lp}/object`, o.id, []));
    }
    if (link.area !== undefined && !target.areas.some((x) => x.id === link.area)) {
      push(unknownRef(`area '${link.area}' in map '${target.id}'`, `${lp}/area`, o.id, []));
    }
  });
}

/**
 * Validates one dynamic (runtime) object against its map and project, as
 * `validateRuntimeState` would. Paths are relative to the object. Does not
 * check id collisions; the caller owns the id space.
 */
export function validateDynamicObject(
  object: MapObject,
  map: MapDefinition,
  defs: { readonly project?: ProjectDefinition | undefined; readonly maps: readonly MapDefinition[] },
): Diagnostic[] {
  const base: Context = { map: map.id };
  const wrapped = { schemaVersion: 1, kind: "atlas-runtime-state", maps: { [map.id]: { objects: [object] } } };
  const prefix = `/maps/${pointerSegment(map.id)}/objects/0`;
  const structural = validateDocument("runtimeState", wrapped, base).map((d) =>
    d.path.startsWith(prefix) ? { ...d, path: d.path.slice(prefix.length) } : d,
  );
  if (structural.length > 0) return structural;
  const { list, push } = collector(base);
  const objectTypes = new Map((defs.project?.objectTypes ?? []).map((t) => [t.id, t]));
  const maps = new Map(defs.maps.map((m) => [m.id, m]));
  checkObjectSemantics(
    object,
    "",
    {
      map,
      project: defs.project,
      regionIds: new Set(map.regions.map((r) => r.id)),
      layerIds: new Set(map.layers.map((l) => l.id)),
      objectTypes,
      maps,
    },
    push,
    {},
  );
  return list;
}

/** Validates a runtime snapshot against the loaded definitions (ADR-0008). */
export function validateRuntimeState(state: RuntimeState, defs: ProjectState): Diagnostic[] {
  const structural = validateDocument("runtimeState", state);
  if (structural.length > 0) return structural;
  const { list, push } = collector({});
  const maps = new Map(defs.maps.map((m) => [m.id, m]));
  const objectTypes = new Map((defs.project.objectTypes ?? []).map((t) => [t.id, t]));
  for (const [mapId, mapState] of Object.entries(state.maps)) {
    const base = `/maps/${pointerSegment(mapId)}`;
    const map = maps.get(mapId);
    if (!map) {
      push({
        severity: "error",
        code: "ATLAS_MAP_UNKNOWN",
        message: `Runtime state refers to unknown map '${mapId}'`,
        path: base,
        id: mapId,
        ...suggestion(mapId, [...maps.keys()]),
      });
      continue;
    }
    const staticIds = new Set(map.objects.map((o) => o.id));
    const seen = new Set<string>();
    const regionIds = new Set(map.regions.map((r) => r.id));
    const layerIds = new Set(map.layers.map((l) => l.id));
    (mapState.objects ?? []).forEach((o, i) => {
      const path = `${base}/objects/${i}`;
      if (staticIds.has(o.id) || seen.has(o.id)) {
        push({
          severity: "error",
          code: "ATLAS_ID_DUPLICATE",
          message: staticIds.has(o.id)
            ? `Dynamic object '${o.id}' collides with a static object`
            : `Duplicate dynamic object '${o.id}'`,
          path: `${path}/id`,
          id: o.id,
        });
      }
      seen.add(o.id);
      checkObjectSemantics(o, path, { map, project: defs.project, regionIds, layerIds, objectTypes, maps }, push, {});
    });
    for (const objectId of Object.keys(mapState.overrides ?? {})) {
      if (!staticIds.has(objectId)) {
        push({
          severity: "warning",
          code: "ATLAS_REF_ORPHANED",
          message: `Override for '${objectId}' has no static object; it is ignored`,
          path: `${base}/overrides/${pointerSegment(objectId)}`,
          id: objectId,
        });
      }
    }
    for (const layerId of Object.keys(mapState.layers ?? {})) {
      if (!layerIds.has(layerId)) {
        push({
          severity: "warning",
          code: "ATLAS_REF_ORPHANED",
          message: `Layer override for unknown layer '${layerId}' is ignored`,
          path: `${base}/layers/${pointerSegment(layerId)}`,
          id: layerId,
        });
      }
    }
  }
  return list;
}

// ---------------------------------------------------------------------------
// helpers

function duplicates(items: readonly { id: string }[], path: string, what: string, push: Push): void {
  const first = new Map<string, number>();
  items.forEach((item, i) => {
    const prev = first.get(item.id);
    if (prev === undefined) {
      first.set(item.id, i);
      return;
    }
    push({
      severity: "error",
      code: "ATLAS_ID_DUPLICATE",
      message: `Duplicate ${what} id '${item.id}' (first at ${path}/${prev})`,
      path: `${path}/${i}`,
      id: item.id,
    });
  });
}

function unknownRef(
  what: string,
  path: string,
  id: string | undefined,
  known: string[],
  hint?: string,
): Omit<Diagnostic, "file" | "map"> {
  const name = what.match(/'([^']*)'/)?.[1] ?? "";
  const s = suggestion(name, known);
  return {
    severity: "error",
    code: "ATLAS_REF_UNKNOWN",
    message: `Unknown ${what}`,
    path,
    ...(id !== undefined ? { id } : {}),
    ...(hint !== undefined
      ? { hint }
      : s.hint !== undefined
        ? s
        : known.length
          ? { hint: `Known: ${known.slice(0, 20).join(", ")}` }
          : {}),
  };
}

function suggestion(name: string, known: readonly string[]): { hint?: string } {
  const close = known.find((k) => k.toLowerCase() === name.toLowerCase() || levenshteinLE(k, name, 2));
  return close !== undefined ? { hint: `Did you mean '${close}'?` } : {};
}

function levenshteinLE(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]!;
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]!;
      prev[j] = Math.min(prev[j]! + 1, prev[j - 1]! + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length]! <= max;
}

function checkStyleRef(
  style: StyleRef | undefined,
  project: ProjectDefinition,
  path: string,
  push: Push,
  options: ValidateOptions,
): void {
  if (style === undefined) return;
  if (typeof style === "string") {
    if (!Object.hasOwn(project.styles ?? {}, style))
      push(unknownRef(`style '${style}'`, path, undefined, Object.keys(project.styles ?? {})));
    return;
  }
  const icons = [style.marker?.icon, ...Object.values(style.states ?? {}).map((s) => s.marker?.icon)];
  for (const icon of icons) if (icon !== undefined) checkAsset(icon, `${path}/marker/icon`, undefined, push, options);
}

function checkAsset(asset: string, path: string, id: string | undefined, push: Push, options: ValidateOptions): void {
  if (options.assetExists && !options.assetExists(asset)) {
    push({
      severity: "error",
      code: "ATLAS_ASSET_MISSING",
      message: `Asset '${asset}' does not exist`,
      path,
      ...(id !== undefined ? { id } : {}),
      hint: "Paths are relative to the project directory and use '/'.",
    });
  }
}

function checkGeometryDiagnostics(g: Geometry, path: string, id: string, push: Push): void {
  for (const issue of checkGeometry(g)) {
    push({
      severity: issue.severity,
      code: "ATLAS_GEOMETRY_INVALID",
      message: `${issue.message} (${issue.code})`,
      path: `${path}${issue.path}`,
      id,
    });
  }
}

function checkBounds(g: Geometry, bounds: Rect, path: string, id: string, push: Push): void {
  const b = boundsOfGeometry(g);
  if (!b) return;
  if (
    b.x < bounds.x ||
    b.y < bounds.y ||
    b.x + b.width > bounds.x + bounds.width ||
    b.y + b.height > bounds.y + bounds.height
  ) {
    push({
      severity: "warning",
      code: "ATLAS_OBJECT_OUT_OF_BOUNDS",
      message: "Geometry lies (partly) outside the map bounds",
      path,
      id,
      hint: "Allowed, but it is not shown in the default view. Extend the map bounds or add a region.",
    });
  }
}
