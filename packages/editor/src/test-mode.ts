/**
 * @module editor/test-mode
 * Isolated test mode (brief §15): a separate Atlas instance loaded from a
 * copy of the editor state. Test objects live only in its runtime overlay
 * (ADR-0008); the editor store and the files are never touched.
 * @since 0.5.0
 */

import {
  createAtlas,
  createSeededRandom,
  type Atlas,
  type Geometry,
  type MapDefinition,
  type MapHandle,
  type MapObject,
  type ObjectTypeDefinition,
  type PlacementConstraints,
  type PlacementResult,
  type PositionCheck,
  type ProjectState,
  type Rect,
  type Vec2,
} from "atlas-kartographer";

/** Object type the test mode adds when the project has no point type (only inside the test atlas). */
export const TEST_TYPE: ObjectTypeDefinition = { id: "atlas-test", name: "Testobjekt", geometry: ["Point"] };

/** Conditions of the test form (all optional; empty lists mean "no condition"). */
export interface TestConditions {
  readonly regions?: readonly string[];
  readonly inAreaTypes?: readonly string[];
  readonly notInAreaTypes?: readonly string[];
  readonly inAreas?: readonly string[];
  readonly notInAreas?: readonly string[];
  /** Minimum distance to other objects; 0 or absent: off. */
  readonly minDistance?: number;
  /** Object types the distance applies to; empty: all. */
  readonly minDistanceTypes?: readonly string[];
}

export interface GenerateOptions {
  readonly count: number;
  /** Object type of the generated objects; default: first point type. */
  readonly type?: string;
  readonly layer?: string;
  readonly maxAttempts?: number;
}

export interface GenerateResult {
  /** Positions asked for. */
  readonly requested: number;
  /** Ids of the created test objects. */
  readonly created: readonly string[];
  readonly results: readonly PlacementResult[];
  /** Candidates drawn in total. */
  readonly attempts: number;
}

/** Placement constraints of the runtime API from the form values. */
export function toConstraints(c: TestConditions): PlacementConstraints {
  const list = (v: readonly string[] | undefined) => (v && v.length ? [...v] : undefined);
  const k: Record<string, unknown> = {
    regions: list(c.regions),
    inAreaTypes: list(c.inAreaTypes),
    notInAreaTypes: list(c.notInAreaTypes),
    inAreas: list(c.inAreas),
    notInAreas: list(c.notInAreas),
  };
  if (c.minDistance && c.minDistance > 0) {
    k.minDistanceToObjects = {
      distance: c.minDistance,
      ...(c.minDistanceTypes?.length ? { types: [...c.minDistanceTypes] } : {}),
      origin: "any",
    };
  }
  for (const key of Object.keys(k)) if (k[key] === undefined) delete k[key];
  return k as PlacementConstraints;
}

/** Shapes that make the conditions visible on the map (world coordinates). */
export interface ConditionShapes {
  /** Allowed regions. */
  readonly regions: readonly Rect[];
  /** Areas a position must lie in. */
  readonly include: readonly (readonly Vec2[][])[];
  /** Areas a position must not lie in. */
  readonly exclude: readonly (readonly Vec2[][])[];
  /** Keep-out circles around objects (points only; lines and polygons are listed by id). */
  readonly circles: readonly { readonly center: Vec2; readonly radius: number; readonly id: string }[];
  /** Objects with other geometries the distance also applies to. */
  readonly distanceFrom: readonly string[];
}

export class TestSession {
  readonly atlas: Atlas;
  readonly #addedType: boolean;
  #seed: number | string;

  constructor(state: ProjectState, seed: number | string = 1) {
    this.#seed = seed;
    this.atlas = createAtlas({ random: createSeededRandom(seed), logger: null });
    const types = state.project.objectTypes ?? [];
    this.#addedType = !types.some((t) => t.geometry.includes("Point"));
    const project = this.#addedType ? { ...state.project, objectTypes: [...types, TEST_TYPE] } : state.project;
    const diagnostics = this.atlas.loadProject(project, state.maps);
    const errors = diagnostics.filter((d) => d.severity === "error");
    if (errors.length) throw new Error(`Test mode cannot load the project: ${errors[0]!.message}`);
  }

  get seed(): number | string {
    return this.#seed;
  }

  /** Merged state (definitions plus test overlay) for the map view. */
  state(): ProjectState {
    return this.atlas.state();
  }

  map(id: string): MapHandle {
    return this.atlas.map(id);
  }

  /** Point types usable for test objects (with the added test type if needed). */
  pointTypes(): ObjectTypeDefinition[] {
    return this.atlas.types.objects.filter((t) => t.geometry.includes("Point"));
  }

  /** Test objects (dynamic) of a map. */
  testObjects(mapId: string): readonly MapObject[] {
    return this.map(mapId).objects.list({ origin: "dynamic" });
  }

  isTestObject(mapId: string, id: string): boolean {
    return this.map(mapId).objects.origin(id) === "dynamic";
  }

  /** Draws positions and creates test objects there (as many as could be placed). */
  generate(
    mapId: string,
    conditions: TestConditions,
    options: GenerateOptions,
    seed?: number | string,
  ): GenerateResult {
    const map = this.map(mapId);
    const type = options.type ?? this.pointTypes()[0]?.id ?? TEST_TYPE.id;
    const layer = this.#layerFor(map, type, options.layer);
    const random = seed === undefined ? undefined : createSeededRandom(seed);
    if (seed !== undefined) this.#seed = seed;
    const requested = Math.max(0, Math.floor(options.count));
    const results = map.positions.randomMany(requested, toConstraints(conditions), {
      ...(random ? { random } : {}),
      ...(options.maxAttempts ? { maxAttempts: options.maxAttempts } : {}),
    });
    const created: string[] = [];
    const existing = this.testObjects(mapId).length;
    for (const r of results) {
      if (!r.ok) continue;
      const o = map.objects.create({
        type,
        name: `Test ${existing + created.length + 1}`,
        geometry: { type: "Point", coordinates: r.position },
        ...(layer ? { layer } : {}),
      });
      created.push(o.id);
    }
    return { requested, created, results, attempts: results.reduce((n, r) => n + r.attempts, 0) };
  }

  /** Requested layer, else the type's default layer if the map has it, else the top layer. */
  #layerFor(map: MapHandle, typeId: string, wanted: string | undefined): string | undefined {
    const layers = [...map.layers.list()].sort((a, b) => a.order - b.order);
    if (wanted && layers.some((l) => l.id === wanted)) return wanted;
    const type = this.atlas.types.objects.find((t) => t.id === typeId);
    if (type?.defaultLayer && layers.some((l) => l.id === type.defaultLayer)) return type.defaultLayer;
    return layers.at(-1)?.id;
  }

  validate(mapId: string, p: Vec2, conditions: TestConditions): PositionCheck {
    return this.map(mapId).positions.validate(p, toConstraints(conditions));
  }

  /** Moves a test object; static objects cannot be moved at runtime (ADR-0008). */
  move(mapId: string, id: string, to: Geometry): boolean {
    if (!this.isTestObject(mapId, id)) return false;
    this.map(mapId).objects.move(id, to);
    return true;
  }

  remove(mapId: string, id: string): boolean {
    if (!this.isTestObject(mapId, id)) return false;
    this.map(mapId).objects.remove(id);
    return true;
  }

  /** Visibility of any object (static objects through an override). */
  toggleVisible(mapId: string, id: string): boolean {
    const map = this.map(mapId);
    const o = map.objects.get(id);
    if (!o) return false;
    map.objects.setVisible(id, o.visible === false);
    return true;
  }

  toggleLayer(mapId: string, layerId: string): void {
    const map = this.map(mapId);
    const layer = map.layers.list().find((l) => l.id === layerId);
    if (layer) map.layers.setVisible(layerId, layer.visible === false);
  }

  /** Discards the overlay of one map (all test objects and overrides). */
  reset(mapId?: string): void {
    this.atlas.runtime.clear(mapId);
  }

  /** Overlay as runtime JSON (for inspection; never written into the project). */
  snapshot(): string {
    return JSON.stringify(this.atlas.runtime.snapshot(), null, 2);
  }

  /** Visible form of the conditions on a map. */
  shapes(mapId: string, c: TestConditions): ConditionShapes {
    const map = this.map(mapId);
    const view: MapDefinition = map.view();
    const regions = (c.regions ?? []).flatMap((id) => {
      const r = map.regions.get(id);
      return r ? [r.bounds] : [];
    });
    const areaRings = (ids: readonly string[] = [], types: readonly string[] = []) =>
      view.areas
        .filter((a) => ids.includes(a.id) || types.includes(a.type))
        .map((a) => a.geometry.coordinates as Vec2[][]);
    const circles: { center: Vec2; radius: number; id: string }[] = [];
    const distanceFrom: string[] = [];
    if (c.minDistance && c.minDistance > 0) {
      const types = c.minDistanceTypes ?? [];
      for (const o of view.objects) {
        if (types.length && !types.includes(o.type)) continue;
        if (o.geometry.type === "Point")
          circles.push({ center: o.geometry.coordinates, radius: c.minDistance, id: o.id });
        else distanceFrom.push(o.id);
      }
    }
    return {
      regions,
      include: areaRings(c.inAreas, c.inAreaTypes),
      exclude: areaRings(c.notInAreas, c.notInAreaTypes),
      circles,
      distanceFrom,
    };
  }
}
