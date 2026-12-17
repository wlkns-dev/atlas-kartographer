/**
 * @module runtime/atlas
 * The Atlas instance (ADR-0008): immutable map definitions plus one runtime
 * overlay per map (dynamic objects, presentation overrides for static
 * objects, layer visibility). Reads return the merged view. Model events are
 * dispatched synchronously after each change. DOM-free, deterministic.
 * @since 0.3.0
 */

import { AtlasError } from "../core/errors.js";
import { createLogger, type Logger } from "../core/logger.js";
import { createSeededRandom, type RandomSource } from "../core/random.js";
import { mergeSelfTestReports, type SelfTestReport } from "../core/selftest.js";
import { coordsSelfTest, geometrySelfTest, modelSelfTest, randomSelfTest } from "../core/selftests.js";
import { boundsOfGeometry, pointInPolygon } from "../core/geometry/algorithms.js";
import { rectCenter, rectContains, type Rect, type Vec2 } from "../core/geometry/vec.js";
import type { Geometry } from "../core/geometry/types.js";
import { createImageTransform, type ImageTransform } from "../core/coords/placement.js";
import { hasErrors, type Diagnostic } from "../core/model/diagnostics.js";
import { readBundle, type AtlasBundle } from "../core/model/bundle.js";
import { readDocument } from "../core/model/document.js";
import { canonicalize } from "../core/model/serialize.js";
import { validateDynamicObject, validateMap, validateProject, validateRuntimeState } from "../core/model/validate.js";
import type {
  Area,
  AreaTypeDefinition,
  Layer,
  MapDefinition,
  MapObject,
  MapRuntimeState,
  ObjectOverride,
  ObjectTypeDefinition,
  ProjectDefinition,
  ProjectState,
  Region,
  RuntimeState,
} from "../core/model/types.js";
import { runtimeSelfTest } from "./selftest.js";
import {
  queryObjects,
  randomPosition,
  randomPositions,
  validatePosition,
  type ObjectQuery,
  type PlaceManyOptions,
  type PlacementConstraints as CorePlacementConstraints,
  type PlacementOptions,
  type PlacementResult,
  type PositionCheck,
  type QueryContext,
} from "./query.js";

/** Placement constraints of the API; `predicate` also receives the map handle. */
export type PlacementConstraints = Omit<CorePlacementConstraints, "predicate"> & {
  readonly predicate?: (p: Vec2, map: MapHandle) => boolean;
};

// ---------------------------------------------------------------------------
// public types

export type Unsubscribe = () => void;
export type ObjectOrigin = "static" | "dynamic";

/** Input for dynamic objects. Without `id`, Atlas assigns `<type>-<n>`. */
export type ObjectInput = Omit<MapObject, "id"> & { readonly id?: string };

/**
 * Changes to an object. A key with value `undefined` removes the property
 * (dynamic objects only). Static objects accept `visible`, `interactive`,
 * `state` and `style` only (ADR-0008).
 */
export type ObjectPatch = { -readonly [K in Exclude<keyof MapObject, "id">]?: MapObject[K] | undefined };

/** Presentation properties of static objects that the overlay may change. */
export const OVERRIDABLE_PROPERTIES = ["visible", "interactive", "state", "style"] as const;

export interface MapSummary {
  readonly id: string;
  readonly name: string;
  readonly bounds: Rect;
  readonly regions: number;
  readonly layers: number;
  readonly areas: number;
  readonly staticObjects: number;
  readonly dynamicObjects: number;
}

export type AtlasEventName =
  | "object:created"
  | "object:updated"
  | "object:removed"
  | "object:expired"
  | "layer:visibility"
  | "map:registered"
  | "map:unregistered"
  | "runtime:restored"
  | "runtime:cleared";

export interface AtlasEvent {
  readonly type: AtlasEventName;
  /** Affected map; absent for `runtime:restored` and `runtime:cleared` of all maps. */
  readonly map?: string;
  /** Object or layer id. */
  readonly id?: string;
  /** Merged object after the change (created, updated). */
  readonly object?: MapObject;
  /** Merged object before the change (updated, removed, expired). */
  readonly previous?: MapObject;
  /** New layer visibility (`layer:visibility`). */
  readonly visible?: boolean;
}

export interface ObjectListFilter {
  readonly origin?: ObjectOrigin | "any";
}

export interface MapHandle {
  readonly id: string;
  /** The immutable definition (without overlay). */
  definition(): MapDefinition;
  /** Definition merged with the overlay; same instance until the map changes. */
  view(): MapDefinition;
  regions: {
    list(): readonly Region[];
    get(id: string): Region | undefined;
    /** Regions whose bounds contain the point. */
    at(point: Vec2): Region[];
  };
  layers: {
    /** Layers with runtime visibility applied. */
    list(): readonly Layer[];
    setVisible(layerId: string, visible: boolean): void;
  };
  objects: {
    get(id: string): MapObject | undefined;
    list(filter?: ObjectListFilter): readonly MapObject[];
    /** Filtered, sorted (id or distance) merged objects. */
    query(q?: ObjectQuery): MapObject[];
    origin(id: string): ObjectOrigin | undefined;
    create(input: ObjectInput): MapObject;
    upsert(input: ObjectInput): MapObject;
    update(id: string, patch: ObjectPatch): MapObject;
    move(id: string, to: Vec2 | Geometry): MapObject;
    remove(id: string): void;
    setVisible(id: string, visible: boolean): void;
    setInteractive(id: string, interactive: boolean): void;
    setState(id: string, state: string | null): void;
  };
  areas: {
    list(filter?: { types?: readonly string[] }): readonly Area[];
    get(id: string): Area | undefined;
    /** All areas containing the point (boundary counts as inside). */
    at(point: Vec2, filter?: { types?: readonly string[] }): Area[];
    contains(areaId: string, point: Vec2): boolean;
  };
  coords: {
    imageToWorld(regionId: string, uv: Vec2): Vec2;
    worldToImage(regionId: string, p: Vec2): Vec2;
    pixelToWorld(regionId: string, px: Vec2): Vec2;
    worldToPixel(regionId: string, p: Vec2): Vec2;
  };
  positions: {
    validate(p: Vec2, c?: PlacementConstraints): PositionCheck;
    /** Uses `options.random` or the atlas random source. */
    random(c?: PlacementConstraints, options?: PlacementOptions): PlacementResult;
    randomMany(n: number, c?: PlacementConstraints, options?: PlaceManyOptions): PlacementResult[];
  };
}

export interface RuntimeApi {
  /** The overlay only, canonical. Maps without overlay content are omitted. */
  snapshot(): RuntimeState;
  /**
   * Replaces the overlay of every map. Accepts JSON text or an object
   * (migrated if older). On errors nothing changes and the diagnostics are
   * returned; orphaned overrides are reported as warnings and dropped.
   */
  restore(state: RuntimeState | string | unknown): Diagnostic[];
  /** Discards the overlay of one map or of all maps. */
  clear(mapId?: string): void;
  /** Removes dynamic objects with `lifecycle.expiresAt <= now`; returns their ids. */
  expire(now: number): string[];
}

export interface AtlasOptions {
  /** Default random source (used by placement, ATLAS-012). Default: createSeededRandom(0). */
  readonly random?: RandomSource;
  readonly logger?: Logger | null;
  /** Deep-freeze loaded definitions and returned objects. Default true. */
  readonly freeze?: boolean;
}

export interface Atlas {
  loadProject(project: ProjectDefinition, maps: readonly MapDefinition[]): Diagnostic[];
  loadBundle(bundle: AtlasBundle | string): Diagnostic[];
  registerMap(map: MapDefinition): Diagnostic[];
  unregisterMap(mapId: string): void;
  listMaps(): MapSummary[];
  hasMap(mapId: string): boolean;
  map(mapId: string): MapHandle;
  readonly types: { readonly objects: readonly ObjectTypeDefinition[]; readonly areas: readonly AreaTypeDefinition[] };
  readonly random: RandomSource;
  /** Listen to one event, or to all with `"*"`. */
  on(event: AtlasEventName | "*", listener: (event: AtlasEvent) => void): Unsubscribe;
  readonly runtime: RuntimeApi;
  /** Merged view of project and maps, e.g. for `createMapView` / `MapView.setState`. */
  state(): ProjectState;
  /** Definitions without overlay, canonical. */
  exportProject(): { project: ProjectDefinition; maps: MapDefinition[] };
  selfTest(): SelfTestReport;
}

// ---------------------------------------------------------------------------
// implementation

interface Overlay {
  dynamic: Map<string, MapObject>;
  overrides: Map<string, ObjectOverride>;
  layers: Map<string, boolean>;
}

interface Entry {
  def: MapDefinition;
  staticIds: Map<string, number>;
  overlay: Overlay;
  view: MapDefinition | undefined;
  transforms: Map<string, ImageTransform>;
}

const EMPTY_PROJECT: ProjectDefinition = { schemaVersion: 1, id: "atlas", name: "Atlas", maps: [] };

const emptyOverlay = (): Overlay => ({ dynamic: new Map(), overrides: new Map(), layers: new Map() });

const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

/** Value as the renderer interprets it: visible/interactive default to true, state to null. */
const effective = (key: string, value: unknown): unknown =>
  value !== undefined ? value : key === "visible" || key === "interactive" ? true : key === "state" ? null : undefined;

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

const fail = (
  code: ConstructorParameters<typeof AtlasError>[0],
  message: string,
  details?: Record<string, unknown>,
  hint?: string,
) =>
  new AtlasError(code, message, {
    ...(details !== undefined ? { details } : {}),
    ...(hint !== undefined ? { hint } : {}),
  });

function translateGeometry(g: Geometry, d: Vec2): Geometry {
  const t = (p: Vec2): Vec2 => [p[0] + d[0], p[1] + d[1]];
  switch (g.type) {
    case "Point":
      return { type: "Point", coordinates: t(g.coordinates) };
    case "LineString":
      return { type: "LineString", coordinates: g.coordinates.map(t) };
    case "Polygon":
      return { type: "Polygon", coordinates: g.coordinates.map((ring) => ring.map(t)) };
  }
}

const isVec2 = (v: unknown): v is Vec2 =>
  Array.isArray(v) && v.length === 2 && typeof v[0] === "number" && typeof v[1] === "number";

export function createAtlas(options: AtlasOptions = {}): Atlas {
  const log = createLogger(options.logger ?? null, { baseContext: { module: "runtime" } });
  const random = options.random ?? createSeededRandom(0);
  const freeze = options.freeze !== false;
  const seal = <T>(v: T): T => (freeze ? deepFreeze(v) : v);

  let project: ProjectDefinition = EMPTY_PROJECT;
  /** False until loadProject: project-dependent checks (types, styles) are skipped. */
  let projectLoaded = false;
  const entries = new Map<string, Entry>();
  const listeners = new Map<string, Set<(e: AtlasEvent) => void>>();
  let stateCache: ProjectState | undefined;
  let idCounter = 0;

  // -- events --------------------------------------------------------------

  const emit = (event: AtlasEvent): void => {
    for (const key of [event.type, "*"]) {
      for (const fn of [...(listeners.get(key) ?? [])]) {
        try {
          fn(event);
        } catch (e) {
          log.error("Atlas event listener failed", { event: event.type, error: String(e) });
        }
      }
    }
  };

  // -- entries & merged view ----------------------------------------------

  const entry = (mapId: string): Entry => {
    const e = entries.get(mapId);
    if (!e) {
      throw fail("ATLAS_MAP_UNKNOWN", `Map '${mapId}' is not registered`, { map: mapId }, "See atlas.listMaps().");
    }
    return e;
  };

  const touch = (e: Entry): void => {
    e.view = undefined;
    stateCache = undefined;
  };

  const makeEntry = (def: MapDefinition): Entry => ({
    def,
    staticIds: new Map(def.objects.map((o, i) => [o.id, i])),
    overlay: emptyOverlay(),
    view: undefined,
    transforms: new Map(),
  });

  const mergeStatic = (e: Entry, o: MapObject): MapObject => {
    const ov = e.overlay.overrides.get(o.id);
    if (!ov) return o;
    const merged: Record<string, unknown> = { ...o };
    for (const k of OVERRIDABLE_PROPERTIES) if (Object.hasOwn(ov, k)) merged[k] = ov[k];
    return seal(merged as unknown as MapObject);
  };

  const viewOf = (e: Entry): MapDefinition => {
    if (e.view) return e.view;
    const { def, overlay } = e;
    if (!overlay.layers.size && !overlay.overrides.size && !overlay.dynamic.size) return (e.view = def);
    const layers = overlay.layers.size
      ? def.layers.map((l) => (overlay.layers.has(l.id) ? seal({ ...l, visible: overlay.layers.get(l.id)! }) : l))
      : def.layers;
    const objects =
      overlay.overrides.size || overlay.dynamic.size
        ? [...def.objects.map((o) => mergeStatic(e, o)), ...overlay.dynamic.values()]
        : def.objects;
    e.view = seal({ ...def, layers, objects }) as MapDefinition;
    return e.view;
  };

  const getObject = (e: Entry, id: string): MapObject | undefined => {
    const i = e.staticIds.get(id);
    if (i !== undefined) return mergeStatic(e, e.def.objects[i]!);
    return e.overlay.dynamic.get(id);
  };

  const requireObject = (e: Entry, id: string): MapObject => {
    const o = getObject(e, id);
    if (!o)
      throw fail("ATLAS_OBJECT_UNKNOWN", `Object '${id}' does not exist on map '${e.def.id}'`, { map: e.def.id, id });
    return o;
  };

  const projectState = (): ProjectState => ({ project, maps: [...entries.values()].map((x) => x.def) });
  const validationDefs = () => ({
    project: projectLoaded ? project : undefined,
    maps: [...entries.values()].map((x) => x.def),
  });

  const checkDynamic = (e: Entry, o: MapObject): MapObject => {
    const diagnostics = validateDynamicObject(o, e.def, validationDefs());
    if (hasErrors(diagnostics)) {
      const first = diagnostics.find((d) => d.severity === "error")!;
      throw fail(
        "ATLAS_VALIDATION_FAILED",
        `Object '${o.id}' is invalid: ${first.message}`,
        { map: e.def.id, id: o.id, diagnostics },
        first.hint,
      );
    }
    for (const d of diagnostics) log.warn(d.message, { code: d.code, map: e.def.id, id: o.id });
    return seal(clone(o));
  };

  const nextId = (e: Entry, type: string): string => {
    let id: string;
    do id = `${type}-${++idCounter}`;
    while (e.staticIds.has(id) || e.overlay.dynamic.has(id));
    return id;
  };

  // -- object mutations ---------------------------------------------------

  const putDynamic = (e: Entry, input: ObjectInput, replace: boolean): MapObject => {
    if (!input || typeof input !== "object") throw fail("ATLAS_ARGUMENT_INVALID", "Object input must be an object");
    const id = input.id ?? nextId(e, String(input.type));
    if (e.staticIds.has(id)) {
      throw fail(
        replace ? "ATLAS_OBJECT_STATIC_IMMUTABLE" : "ATLAS_ID_DUPLICATE",
        `'${id}' is a static object of map '${e.def.id}'`,
        { map: e.def.id, id },
        "Dynamic objects need their own id; static objects only accept presentation changes.",
      );
    }
    const previous = e.overlay.dynamic.get(id);
    if (previous && !replace) {
      throw fail("ATLAS_ID_DUPLICATE", `Dynamic object '${id}' already exists on map '${e.def.id}'`, {
        map: e.def.id,
        id,
      });
    }
    const object = checkDynamic(e, { ...input, id } as MapObject);
    e.overlay.dynamic.set(id, object);
    touch(e);
    emit(
      previous
        ? { type: "object:updated", map: e.def.id, id, object, previous }
        : { type: "object:created", map: e.def.id, id, object },
    );
    return object;
  };

  const updateObject = (e: Entry, id: string, patch: ObjectPatch): MapObject => {
    if (!patch || typeof patch !== "object") throw fail("ATLAS_ARGUMENT_INVALID", "Patch must be an object");
    if (Object.hasOwn(patch, "id")) {
      throw fail("ATLAS_ARGUMENT_INVALID", "The id of an object cannot be changed", { map: e.def.id, id });
    }
    const previous = requireObject(e, id);
    const keys = Object.keys(patch) as (keyof ObjectPatch)[];
    if (e.staticIds.has(id)) {
      const forbidden = keys.filter((k) => !(OVERRIDABLE_PROPERTIES as readonly string[]).includes(k));
      if (forbidden.length) {
        throw fail(
          "ATLAS_OBJECT_STATIC_IMMUTABLE",
          `Static object '${id}' only accepts presentation changes, not ${forbidden.join(", ")}`,
          { map: e.def.id, id, properties: forbidden },
          `Allowed at runtime: ${OVERRIDABLE_PROPERTIES.join(", ")}. Change the definition with operations (tools/editor).`,
        );
      }
      const def = e.def.objects[e.staticIds.get(id)!]!;
      const next: Record<string, unknown> = { ...e.overlay.overrides.get(id) };
      for (const k of keys) {
        const value = patch[k];
        // An override equal to the definition (or undefined) is dropped to keep snapshots minimal.
        if (value === undefined || sameJson(effective(k, value), effective(k, def[k]))) delete next[k];
        else next[k] = clone(value);
      }
      if (next.style !== undefined || next.state !== undefined) {
        // Validate references (style names, state pattern) via the dynamic validator on a merged copy.
        const probe = { ...def, ...next } as MapObject;
        const diagnostics = validateDynamicObject(probe, e.def, validationDefs()).filter((d) => d.severity === "error");
        if (diagnostics.length) {
          throw fail("ATLAS_VALIDATION_FAILED", `Override for '${id}' is invalid: ${diagnostics[0]!.message}`, {
            map: e.def.id,
            id,
            diagnostics,
          });
        }
      }
      if (Object.keys(next).length) e.overlay.overrides.set(id, seal(next as ObjectOverride));
      else e.overlay.overrides.delete(id);
    } else {
      const next: Record<string, unknown> = { ...previous };
      for (const k of keys) {
        if (patch[k] === undefined) delete next[k];
        else next[k] = clone(patch[k]);
      }
      e.overlay.dynamic.set(id, checkDynamic(e, next as unknown as MapObject));
    }
    const object = getObject(e, id)!;
    if (sameJson(object, previous)) return object;
    touch(e);
    emit({ type: "object:updated", map: e.def.id, id, object, previous });
    return object;
  };

  const removeDynamic = (e: Entry, id: string, type: "object:removed" | "object:expired"): void => {
    const previous = e.overlay.dynamic.get(id)!;
    e.overlay.dynamic.delete(id);
    touch(e);
    emit({ type, map: e.def.id, id, previous });
  };

  const requireDynamic = (e: Entry, id: string, action: string): void => {
    if (e.staticIds.has(id)) {
      throw fail(
        "ATLAS_OBJECT_STATIC_IMMUTABLE",
        `Static object '${id}' cannot be ${action} at runtime`,
        { map: e.def.id, id },
        "Use setVisible(id, false) to hide it, or change the definition with operations (tools/editor).",
      );
    }
    requireObject(e, id);
  };

  // -- handles ------------------------------------------------------------

  const transformOf = (e: Entry, regionId: string): ImageTransform => {
    const cached = e.transforms.get(regionId);
    if (cached) return cached;
    const region = e.def.regions.find((r) => r.id === regionId);
    if (!region) {
      throw fail("ATLAS_REF_UNKNOWN", `Region '${regionId}' does not exist on map '${e.def.id}'`, {
        map: e.def.id,
        id: regionId,
      });
    }
    if (!region.background) {
      throw fail("ATLAS_ARGUMENT_INVALID", `Region '${regionId}' has no background image`, {
        map: e.def.id,
        id: regionId,
      });
    }
    const t = createImageTransform(region.background);
    e.transforms.set(regionId, t);
    return t;
  };

  const areaFilter = (filter?: { types?: readonly string[] }) => {
    const types = filter?.types ? new Set(filter.types) : undefined;
    return (a: Area) => !types || types.has(a.type);
  };

  const queryContext = (e: Entry): QueryContext => ({
    map: viewOf(e),
    objectTypes: project.objectTypes ?? [],
    areaTypes: projectLoaded ? (project.areaTypes ?? []).map((t) => t.id) : undefined,
    isDynamic: (id) => e.overlay.dynamic.has(id),
  });

  const handle = (mapId: string): MapHandle => {
    entry(mapId);
    const live = () => entry(mapId);
    const constraints = (c: PlacementConstraints = {}): CorePlacementConstraints => {
      if (!c || typeof c !== "object" || typeof c.predicate !== "function") return c as CorePlacementConstraints;
      const fn = c.predicate;
      return { ...c, predicate: (p) => fn(p, self) };
    };
    const self: MapHandle = {
      id: mapId,
      definition: () => live().def,
      view: () => viewOf(live()),
      regions: {
        list: () => live().def.regions,
        get: (id) => live().def.regions.find((r) => r.id === id),
        at: (p) => live().def.regions.filter((r) => rectContains(r.bounds, p)),
      },
      layers: {
        list: () => viewOf(live()).layers,
        setVisible(layerId, visible) {
          const e = live();
          const layer = e.def.layers.find((l) => l.id === layerId);
          if (!layer) {
            throw fail("ATLAS_REF_UNKNOWN", `Layer '${layerId}' does not exist on map '${mapId}'`, {
              map: mapId,
              id: layerId,
            });
          }
          const before = e.overlay.layers.get(layerId) ?? layer.visible !== false;
          if (visible === (layer.visible !== false)) e.overlay.layers.delete(layerId);
          else e.overlay.layers.set(layerId, visible);
          if (before === visible) return;
          touch(e);
          emit({ type: "layer:visibility", map: mapId, id: layerId, visible });
        },
      },
      objects: {
        get: (id) => getObject(live(), id),
        list(filter) {
          const e = live();
          const origin = filter?.origin ?? "any";
          if (origin === "dynamic") return [...e.overlay.dynamic.values()];
          const objects = viewOf(e).objects;
          return origin === "static" ? objects.slice(0, e.def.objects.length) : objects;
        },
        query: (q) => queryObjects(queryContext(live()), q),
        origin(id) {
          const e = live();
          return e.staticIds.has(id) ? "static" : e.overlay.dynamic.has(id) ? "dynamic" : undefined;
        },
        create: (input) => putDynamic(live(), input, false),
        upsert: (input) => putDynamic(live(), input, true),
        update: (id, patch) => updateObject(live(), id, patch),
        move(id, to) {
          const e = live();
          requireDynamic(e, id, "moved");
          const current = e.overlay.dynamic.get(id)!;
          let geometry: Geometry;
          if (isVec2(to)) {
            const anchor =
              current.geometry.type === "Point"
                ? current.geometry.coordinates
                : rectCenter(boundsOfGeometry(current.geometry)!);
            geometry = translateGeometry(current.geometry, [to[0] - anchor[0], to[1] - anchor[1]]);
          } else {
            geometry = to;
          }
          return updateObject(e, id, { geometry });
        },
        remove(id) {
          const e = live();
          requireDynamic(e, id, "removed");
          removeDynamic(e, id, "object:removed");
        },
        setVisible: (id, visible) => void updateObject(live(), id, { visible }),
        setInteractive: (id, interactive) => void updateObject(live(), id, { interactive }),
        setState: (id, state) => void updateObject(live(), id, { state }),
      },
      areas: {
        list: (filter) => (filter ? live().def.areas.filter(areaFilter(filter)) : live().def.areas),
        get: (id) => live().def.areas.find((a) => a.id === id),
        at(p, filter) {
          const keep = areaFilter(filter);
          return live().def.areas.filter((a) => keep(a) && pointInPolygon(p, a.geometry));
        },
        contains(areaId, p) {
          const area = live().def.areas.find((a) => a.id === areaId);
          if (!area) {
            throw fail("ATLAS_REF_UNKNOWN", `Area '${areaId}' does not exist on map '${mapId}'`, {
              map: mapId,
              id: areaId,
            });
          }
          return pointInPolygon(p, area.geometry);
        },
      },
      coords: {
        imageToWorld: (r, uv) => transformOf(live(), r).imageToWorld(uv),
        worldToImage: (r, p) => transformOf(live(), r).worldToImage(p),
        pixelToWorld: (r, px) => transformOf(live(), r).pixelToWorld(px),
        worldToPixel: (r, p) => transformOf(live(), r).worldToPixel(p),
      },
      positions: {
        validate: (p, c) => validatePosition(queryContext(live()), p, constraints(c)),
        random: (c, o) => randomPosition(queryContext(live()), constraints(c), random, o),
        randomMany: (n, c, o) => randomPositions(queryContext(live()), n, constraints(c), random, o),
      },
    };
    return self;
  };

  // -- runtime ------------------------------------------------------------

  const snapshotOf = (e: Entry): MapRuntimeState | undefined => {
    const { dynamic, overrides, layers } = e.overlay;
    if (!dynamic.size && !overrides.size && !layers.size) return undefined;
    return {
      ...(dynamic.size ? { objects: [...dynamic.values()] } : {}),
      ...(overrides.size ? { overrides: Object.fromEntries(overrides) } : {}),
      ...(layers.size ? { layers: Object.fromEntries([...layers].map(([id, visible]) => [id, { visible }])) } : {}),
    };
  };

  const runtime: RuntimeApi = {
    snapshot() {
      const maps: Record<string, MapRuntimeState> = {};
      for (const [id, e] of entries) {
        const s = snapshotOf(e);
        if (s) maps[id] = s;
      }
      return canonicalize("runtimeState", { schemaVersion: 1, kind: "atlas-runtime-state", maps }) as RuntimeState;
    },
    restore(input) {
      const read = readDocument("runtimeState", input);
      if (!read.ok) return [...read.diagnostics];
      const diagnostics = [...read.diagnostics, ...validateRuntimeState(read.value, projectState())];
      if (hasErrors(diagnostics)) return diagnostics;
      const next = new Map<string, Overlay>();
      for (const [mapId, s] of Object.entries(read.value.maps)) {
        const e = entries.get(mapId)!;
        const overlay = emptyOverlay();
        for (const o of s.objects ?? []) overlay.dynamic.set(o.id, seal(clone(o)));
        for (const [id, ov] of Object.entries(s.overrides ?? {})) {
          if (e.staticIds.has(id)) overlay.overrides.set(id, seal(clone(ov)));
        }
        const layerIds = new Set(e.def.layers.map((l) => l.id));
        for (const [id, l] of Object.entries(s.layers ?? {})) {
          if (layerIds.has(id) && l.visible !== undefined) overlay.layers.set(id, l.visible);
        }
        next.set(mapId, overlay);
      }
      for (const [mapId, e] of entries) {
        e.overlay = next.get(mapId) ?? emptyOverlay();
        touch(e);
      }
      for (const d of diagnostics) log.warn(d.message, { code: d.code, path: d.path });
      emit({ type: "runtime:restored" });
      return diagnostics;
    },
    clear(mapId) {
      const targets = mapId === undefined ? [...entries.values()] : [entry(mapId)];
      for (const e of targets) {
        e.overlay = emptyOverlay();
        touch(e);
      }
      emit(mapId === undefined ? { type: "runtime:cleared" } : { type: "runtime:cleared", map: mapId });
    },
    expire(now) {
      if (typeof now !== "number" || Number.isNaN(now)) {
        throw fail("ATLAS_ARGUMENT_INVALID", "expire(now) needs a number", { now });
      }
      const expired: string[] = [];
      for (const e of entries.values()) {
        const ids = [...e.overlay.dynamic.values()]
          .filter((o) => o.lifecycle?.expiresAt !== undefined && o.lifecycle.expiresAt <= now)
          .map((o) => o.id)
          .sort();
        for (const id of ids) removeDynamic(e, id, "object:expired");
        expired.push(...ids);
      }
      return expired;
    },
  };

  // -- registration -------------------------------------------------------

  const register = (def: MapDefinition): void => {
    entries.set(def.id, makeEntry(seal(clone(def))));
    stateCache = undefined;
  };

  const atlas: Atlas = {
    loadProject(nextProject, maps) {
      const diagnostics = validateProject({ project: nextProject, maps });
      if (hasErrors(diagnostics)) return diagnostics;
      const old = [...entries.keys()];
      entries.clear();
      stateCache = undefined;
      for (const id of old) emit({ type: "map:unregistered", map: id });
      project = seal(clone(nextProject));
      projectLoaded = true;
      for (const def of maps) register(def);
      for (const def of maps) emit({ type: "map:registered", map: def.id });
      return diagnostics;
    },
    loadBundle(bundle) {
      const read = readBundle(bundle);
      if (!read.ok) return [...read.diagnostics];
      if (hasErrors(read.diagnostics)) return [...read.diagnostics];
      return atlas.loadProject(read.state.project, read.state.maps);
    },
    registerMap(def) {
      if (def && typeof def === "object" && typeof def.id === "string" && entries.has(def.id)) {
        throw fail("ATLAS_ID_DUPLICATE", `Map '${def.id}' is already registered`, { map: def.id });
      }
      const maps = new Map([...entries].map(([id, e]) => [id, e.def]));
      // Maps may be registered one by one: references to maps that are not
      // registered yet (links, parent) are warnings here, not errors.
      const diagnostics = validateMap(def, { ...(projectLoaded ? { project } : {}), maps }).map((d) =>
        d.code === "ATLAS_REF_UNKNOWN" && /\/(?:links\/\d+|parent)\/map$/.test(d.path)
          ? { ...d, severity: "warning" as const }
          : d,
      );
      if (hasErrors(diagnostics)) return diagnostics;
      if (!project.maps.some((m) => m.id === def.id)) {
        project = seal({ ...project, maps: [...project.maps, { id: def.id, file: `maps/${def.id}.map.json` }] });
      }
      register(def);
      emit({ type: "map:registered", map: def.id });
      return diagnostics;
    },
    unregisterMap(mapId) {
      entry(mapId);
      entries.delete(mapId);
      project = seal({ ...project, maps: project.maps.filter((m) => m.id !== mapId) });
      stateCache = undefined;
      emit({ type: "map:unregistered", map: mapId });
    },
    listMaps: () =>
      [...entries.values()].map(({ def, overlay }) => ({
        id: def.id,
        name: def.name,
        bounds: def.bounds,
        regions: def.regions.length,
        layers: def.layers.length,
        areas: def.areas.length,
        staticObjects: def.objects.length,
        dynamicObjects: overlay.dynamic.size,
      })),
    hasMap: (mapId) => entries.has(mapId),
    map: handle,
    get types() {
      return { objects: project.objectTypes ?? [], areas: project.areaTypes ?? [] };
    },
    random,
    on(event, listener) {
      let set = listeners.get(event);
      if (!set) listeners.set(event, (set = new Set()));
      const fn = (e: AtlasEvent) => listener(e);
      set.add(fn);
      return () => void set.delete(fn);
    },
    runtime,
    state() {
      stateCache ??= { project, maps: [...entries.values()].map(viewOf) };
      return stateCache;
    },
    exportProject() {
      const s = projectState();
      return {
        project: canonicalize("project", s.project) as ProjectDefinition,
        maps: s.maps.map((m) => canonicalize("map", m) as MapDefinition),
      };
    },
    selfTest: () =>
      mergeSelfTestReports([
        randomSelfTest(),
        geometrySelfTest(),
        coordsSelfTest(),
        modelSelfTest(),
        runtimeSelfTest(),
      ]),
  };
  return atlas;
}
