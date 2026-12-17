import { describe, expect, it, vi } from "vitest";
import {
  createAtlas,
  createBundle,
  isAtlasError,
  type Atlas,
  type AtlasEvent,
  type MapDefinition,
  type ObjectInput,
} from "atlas-kartographer";
import { connectAtlas } from "atlas-kartographer/renderer";
import { loadExample, mutable } from "./helpers/examples.js";

const load = (options: Parameters<typeof createAtlas>[0] = {}): Atlas => {
  const { state } = loadExample();
  const atlas = createAtlas(options);
  expect(atlas.loadProject(state.project, state.maps).filter((d) => d.severity === "error")).toEqual([]);
  return atlas;
};

const marker = (id: string | undefined, at: [number, number], extra: Partial<ObjectInput> = {}): ObjectInput => ({
  ...(id !== undefined ? { id } : {}),
  type: "waypoint",
  name: `Marker ${id ?? ""}`,
  geometry: { type: "Point", coordinates: at },
  ...extra,
});

const code = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (e) {
    return isAtlasError(e) ? e.code : `non-atlas: ${String(e)}`;
  }
  return undefined;
};

const record = (atlas: Atlas) => {
  const events: AtlasEvent[] = [];
  atlas.on("*", (e) => events.push(e));
  return events;
};

describe("loading", () => {
  it("loads the example project and lists maps", () => {
    const atlas = load();
    expect(atlas.listMaps().map((m) => m.id)).toEqual(["archipelago", "harbor-town"]);
    expect(atlas.listMaps()[0]).toMatchObject({ staticObjects: 5, dynamicObjects: 0, areas: 5, regions: 2 });
    expect(atlas.types.objects.map((t) => t.id)).toContain("waypoint");
    expect(atlas.types.areas.length).toBeGreaterThan(0);
    expect(atlas.hasMap("archipelago")).toBe(true);
  });

  it("rejects an invalid project without changing anything", () => {
    const atlas = load();
    const { state } = loadExample();
    const bad = mutable(state.maps[0]);
    bad.objects[0].type = "nope";
    const diagnostics = atlas.loadProject(state.project, [bad, state.maps[1]!]);
    expect(diagnostics.some((d) => d.code === "ATLAS_REF_UNKNOWN")).toBe(true);
    expect(atlas.map("archipelago").objects.get("eastport")?.type).toBe("settlement");
  });

  it("freezes definitions and isolates them from the caller", () => {
    const { state } = loadExample();
    const atlas = createAtlas();
    atlas.loadProject(state.project, state.maps);
    (state.maps[0] as { name: string }).name = "changed";
    const def = atlas.map("archipelago").definition();
    expect(def.name).not.toBe("changed");
    expect(Object.isFrozen(def.objects[0])).toBe(true);
    const unfrozen = createAtlas({ freeze: false });
    unfrozen.loadProject(state.project, state.maps);
    expect(Object.isFrozen(unfrozen.map("archipelago").definition())).toBe(false);
  });

  it("loads bundles and reports broken ones", () => {
    const { state } = loadExample();
    const atlas = createAtlas();
    expect(atlas.loadBundle(JSON.stringify(createBundle(state)))).toEqual([]);
    expect(atlas.listMaps()).toHaveLength(2);
    expect(atlas.loadBundle("{").map((d) => d.code)).toEqual(["ATLAS_SCHEMA_INVALID"]);
    const broken = mutable(createBundle(state));
    broken.maps[0].objects[0].type = "nope";
    expect(atlas.loadBundle(broken).some((d) => d.code === "ATLAS_REF_UNKNOWN")).toBe(true);
  });

  it("registers and unregisters maps", () => {
    const atlas = load();
    const events = record(atlas);
    const extra: MapDefinition = {
      schemaVersion: 1,
      id: "cave",
      name: "Cave",
      bounds: { x: 0, y: 0, width: 10, height: 10 },
      regions: [],
      layers: [{ id: "places", name: "Places", order: 0 }],
      objects: [],
      areas: [],
    };
    expect(atlas.registerMap(extra)).toEqual([]);
    expect(atlas.exportProject().project.maps.map((m) => m.id)).toContain("cave");
    expect(code(() => atlas.registerMap(extra))).toBe("ATLAS_ID_DUPLICATE");
    expect(
      atlas.registerMap({
        ...extra,
        id: "bad",
        objects: [mutable(marker("x", [1, 1]))].map((o) => ({ ...o, type: "zzz" })),
      }).length,
    ).toBeGreaterThan(0);
    expect(atlas.hasMap("bad")).toBe(false);
    const handle = atlas.map("cave");
    atlas.map("cave").objects.create(marker("m", [1, 1]));
    atlas.unregisterMap("cave");
    expect(code(() => handle.objects.list())).toBe("ATLAS_MAP_UNKNOWN");
    expect(code(() => atlas.unregisterMap("cave"))).toBe("ATLAS_MAP_UNKNOWN");
    expect(atlas.exportProject().project.maps.map((m) => m.id)).not.toContain("cave");
    expect(events.map((e) => e.type)).toEqual(["map:registered", "object:created", "map:unregistered"]);
  });

  it("registers a map into an empty atlas", () => {
    const atlas = createAtlas();
    const { state } = loadExample();
    // Without a project, project-dependent checks (types, styles) are skipped.
    expect(atlas.registerMap(mutable(state.maps[0])).filter((d) => d.severity === "error")).toEqual([]);
    expect(atlas.registerMap(mutable(state.maps[1])).filter((d) => d.severity === "error")).toEqual([]);
    expect(atlas.exportProject().project.maps.map((m) => m.id)).toEqual(["archipelago", "harbor-town"]);
    expect(atlas.map("archipelago").objects.create(marker("any", [1, 1], { type: "free-type" })).type).toBe(
      "free-type",
    );
  });

  it("emits unregister/register when a project is replaced", () => {
    const atlas = load();
    const events = record(atlas);
    const { state } = loadExample();
    atlas.loadProject(state.project, state.maps);
    expect(events.map((e) => `${e.type}:${e.map}`)).toEqual([
      "map:unregistered:archipelago",
      "map:unregistered:harbor-town",
      "map:registered:archipelago",
      "map:registered:harbor-town",
    ]);
  });
});

describe("dynamic objects", () => {
  it("creates, updates, moves and removes dynamic objects with events", () => {
    const atlas = load();
    const m = atlas.map("archipelago");
    const events = record(atlas);
    const created = m.objects.create(marker("beacon", [610, 420]));
    expect(Object.isFrozen(created)).toBe(true);
    expect(m.objects.origin("beacon")).toBe("dynamic");
    expect(m.objects.list({ origin: "dynamic" }).map((o) => o.id)).toEqual(["beacon"]);
    expect(m.objects.list({ origin: "static" })).toHaveLength(5);
    expect(m.objects.list()).toHaveLength(6);

    const updated = m.objects.update("beacon", { name: "Beacon", label: undefined, metadata: { a: 1 } });
    expect(updated).toMatchObject({ name: "Beacon", metadata: { a: 1 } });
    m.objects.update("beacon", { metadata: undefined });
    expect(m.objects.get("beacon")?.metadata).toBeUndefined();

    expect(m.objects.move("beacon", [620, 430]).geometry).toEqual({ type: "Point", coordinates: [620, 430] });
    m.objects.remove("beacon");
    expect(m.objects.get("beacon")).toBeUndefined();
    expect(events.map((e) => e.type)).toEqual([
      "object:created",
      "object:updated",
      "object:updated",
      "object:updated",
      "object:removed",
    ]);
    expect(events[1]).toMatchObject({ map: "archipelago", id: "beacon", previous: { name: "Marker beacon" } });
    expect(events[4]?.previous?.id).toBe("beacon");
  });

  it("does not emit for no-op updates", () => {
    const atlas = load();
    const m = atlas.map("archipelago");
    m.objects.create(marker("a", [10, 10]));
    const events = record(atlas);
    m.objects.update("a", { name: "Marker a" });
    m.objects.setState("northhaven", null);
    m.layers.setVisible("places", true);
    expect(events).toEqual([]);
  });

  it("assigns ids when none is given", () => {
    const m = load().map("archipelago");
    expect(m.objects.create(marker(undefined, [1, 1])).id).toBe("waypoint-1");
    m.objects.create(marker("waypoint-3", [1, 1]));
    expect(m.objects.create(marker(undefined, [1, 1])).id).toBe("waypoint-2");
    expect(m.objects.create(marker(undefined, [1, 1])).id).toBe("waypoint-4");
  });

  it("moves lines and polygons by their bounding-box centre or to a new geometry", () => {
    const m = load().map("archipelago");
    m.objects.create({
      id: "trail",
      type: "path",
      name: "Trail",
      geometry: {
        type: "LineString",
        coordinates: [
          [0, 0],
          [10, 20],
        ],
      },
    });
    expect(m.objects.move("trail", [105, 110]).geometry).toEqual({
      type: "LineString",
      coordinates: [
        [100, 100],
        [110, 120],
      ],
    });
    m.objects.create({
      id: "hut",
      type: "building",
      name: "Hut",
      layer: "places",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [0, 0],
            [4, 0],
            [4, 4],
            [0, 4],
            [0, 0],
          ],
        ],
      },
    });
    expect(m.objects.move("hut", [12, 12]).geometry.coordinates[0]).toEqual([
      [10, 10],
      [14, 10],
      [14, 14],
      [10, 14],
      [10, 10],
    ]);
    expect(m.objects.move("hut", { type: "Point", coordinates: [5, 5] }).geometry.type).toBe("Point");
  });

  it("upserts and rejects collisions", () => {
    const atlas = load();
    const m = atlas.map("archipelago");
    const events = record(atlas);
    m.objects.upsert(marker("x", [1, 1]));
    expect(m.objects.upsert(marker("x", [2, 2])).geometry.coordinates).toEqual([2, 2]);
    expect(code(() => m.objects.create(marker("x", [1, 1])))).toBe("ATLAS_ID_DUPLICATE");
    expect(code(() => m.objects.create(marker("eastport", [1, 1])))).toBe("ATLAS_ID_DUPLICATE");
    expect(code(() => m.objects.upsert(marker("eastport", [1, 1])))).toBe("ATLAS_OBJECT_STATIC_IMMUTABLE");
    expect(events.map((e) => e.type)).toEqual(["object:created", "object:updated"]);
  });

  it("validates dynamic objects", () => {
    const warn = vi.fn();
    const atlas = load({ logger: { debug() {}, info() {}, warn, error() {} } });
    const m = atlas.map("archipelago");
    expect(code(() => m.objects.create(marker("a", [1, 1], { type: "unknown-type" })))).toBe("ATLAS_VALIDATION_FAILED");
    expect(
      code(() =>
        m.objects.create({ id: "b", type: "path", name: "B", geometry: { type: "Point", coordinates: [1, 1] } }),
      ),
    ).toBe("ATLAS_VALIDATION_FAILED");
    expect(code(() => m.objects.create(marker("c", [1, 1], { layer: "nope" })))).toBe("ATLAS_VALIDATION_FAILED");
    expect(code(() => m.objects.create({ id: "BAD ID" } as ObjectInput))).toBe("ATLAS_VALIDATION_FAILED");
    expect(code(() => m.objects.create(null as unknown as ObjectInput))).toBe("ATLAS_ARGUMENT_INVALID");
    try {
      m.objects.create(marker("d", [1, 1], { style: "missing-style" }));
    } catch (e) {
      expect(isAtlasError(e) && Array.isArray((e.details as { diagnostics?: unknown }).diagnostics)).toBe(true);
    }
    // Out of bounds is a warning: created and logged.
    m.objects.create(marker("far", [5000, 5000]));
    expect(warn).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ id: "far" }));
    expect(code(() => m.objects.update("far", { geometry: { type: "LineString", coordinates: [[0, 0]] } }))).toBe(
      "ATLAS_VALIDATION_FAILED",
    );
    expect(m.objects.get("far")?.geometry.type).toBe("Point");
  });

  it("rejects bad arguments", () => {
    const m = load().map("archipelago");
    expect(code(() => m.objects.update("eastport", null as never))).toBe("ATLAS_ARGUMENT_INVALID");
    expect(code(() => m.objects.update("eastport", { id: "x" } as never))).toBe("ATLAS_ARGUMENT_INVALID");
    expect(code(() => m.objects.update("ghost", { visible: false }))).toBe("ATLAS_OBJECT_UNKNOWN");
    expect(code(() => m.objects.remove("ghost"))).toBe("ATLAS_OBJECT_UNKNOWN");
    expect(code(() => m.objects.setVisible("ghost", false))).toBe("ATLAS_OBJECT_UNKNOWN");
  });
});

describe("static objects and overrides", () => {
  it("allows presentation overrides only", () => {
    const atlas = load();
    const m = atlas.map("archipelago");
    m.objects.setState("northhaven", "current");
    m.objects.setVisible("southwatch", false);
    m.objects.setInteractive("eastport", false);
    m.objects.update("eastport", { style: "waypoint" });
    expect(m.objects.get("northhaven")?.state).toBe("current");
    expect(m.objects.get("southwatch")?.visible).toBe(false);
    expect(m.objects.get("eastport")).toMatchObject({ interactive: false, style: "waypoint" });
    expect(m.objects.origin("eastport")).toBe("static");
    // The definition stays untouched.
    expect(m.definition().objects.find((o) => o.id === "northhaven")?.state).toBeUndefined();

    expect(code(() => m.objects.update("eastport", { name: "X" }))).toBe("ATLAS_OBJECT_STATIC_IMMUTABLE");
    expect(code(() => m.objects.move("eastport", [1, 1]))).toBe("ATLAS_OBJECT_STATIC_IMMUTABLE");
    expect(code(() => m.objects.remove("eastport"))).toBe("ATLAS_OBJECT_STATIC_IMMUTABLE");
    expect(code(() => m.objects.update("eastport", { style: "no-such-style" }))).toBe("ATLAS_VALIDATION_FAILED");
    expect(code(() => m.objects.setState("eastport", "Not A State"))).toBe("ATLAS_VALIDATION_FAILED");
  });

  it("drops overrides that equal the definition", () => {
    const atlas = load();
    const m = atlas.map("archipelago");
    m.objects.setVisible("southwatch", false);
    m.objects.setVisible("southwatch", true);
    m.objects.setState("northhaven", "current");
    m.objects.update("northhaven", { state: undefined });
    expect(atlas.runtime.snapshot().maps).toEqual({});
  });
});

describe("layers, regions, areas, coords", () => {
  it("overrides layer visibility at runtime", () => {
    const atlas = load();
    const m = atlas.map("archipelago");
    const events = record(atlas);
    m.layers.setVisible("places", false);
    expect(m.layers.list().find((l) => l.id === "places")?.visible).toBe(false);
    expect(m.definition().layers.find((l) => l.id === "places")?.visible).toBe(true);
    expect(atlas.runtime.snapshot().maps.archipelago?.layers).toEqual({ places: { visible: false } });
    m.layers.setVisible("places", true);
    expect(atlas.runtime.snapshot().maps).toEqual({});
    expect(events.map((e) => [e.type, e.id, e.visible])).toEqual([
      ["layer:visibility", "places", false],
      ["layer:visibility", "places", true],
    ]);
    expect(code(() => m.layers.setVisible("nope", true))).toBe("ATLAS_REF_UNKNOWN");
  });

  it("answers region and area lookups", () => {
    const m = load().map("archipelago");
    expect(m.regions.list().map((r) => r.id)).toEqual(["east", "west"]);
    expect(m.regions.get("east")?.id).toBe("east");
    expect(m.regions.at([700, 100]).map((r) => r.id)).toEqual(["east"]);
    expect(
      m.regions
        .at([500, 100])
        .map((r) => r.id)
        .sort(),
    ).toEqual(["east", "west"]);
    expect(m.areas.list().length).toBe(5);
    expect(m.areas.list({ types: ["hazard"] }).map((a) => a.id)).toEqual(["reef", "storm-belt"]);
    expect(m.areas.get("reef")?.type).toBe("hazard");
    expect(m.areas.at([450, 200]).map((a) => a.id)).toEqual(["reef"]);
    expect(m.areas.at([450, 200], { types: ["land"] })).toEqual([]);
    expect(m.areas.contains("reef", [450, 200])).toBe(true);
    expect(m.areas.contains("reef", [10, 10])).toBe(false);
    expect(code(() => m.areas.contains("nope", [0, 0]))).toBe("ATLAS_REF_UNKNOWN");
  });

  it("converts between image and world coordinates per region", () => {
    const m = load().map("archipelago");
    expect(m.coords.imageToWorld("east", [0.5, 0.5])).toEqual([750, 300]);
    expect(m.coords.worldToImage("east", [750, 300])).toEqual([0.5, 0.5]);
    expect(m.coords.pixelToWorld("west", [250, 300])).toEqual([250, 300]);
    expect(m.coords.worldToPixel("west", [250, 300])).toEqual([250, 300]);
    expect(code(() => m.coords.imageToWorld("nope", [0, 0]))).toBe("ATLAS_REF_UNKNOWN");
    const town = load().map("harbor-town");
    const plain = town.regions.list().find((r) => !r.background);
    if (plain) expect(code(() => town.coords.imageToWorld(plain.id, [0, 0]))).toBe("ATLAS_ARGUMENT_INVALID");
  });
});

describe("runtime snapshot / restore / clear / expire", () => {
  it("restores the example runtime state and round-trips it canonically", () => {
    const atlas = load();
    const { runtime } = loadExample();
    const events = record(atlas);
    expect(atlas.runtime.restore(runtime)).toEqual([]);
    const m = atlas.map("archipelago");
    expect(m.objects.get("beacon-1")?.name).toBe("Signal beacon");
    expect(m.objects.get("northhaven")?.state).toBe("current");
    expect(m.objects.get("southwatch")?.visible).toBe(false);
    const snap = atlas.runtime.snapshot();
    expect(snap.maps.archipelago?.objects?.[0]?.id).toBe("beacon-1");
    expect(snap.maps.archipelago?.overrides).toEqual(runtime.maps.archipelago?.overrides);
    expect(atlas.runtime.restore(JSON.stringify(snap))).toEqual([]);
    expect(atlas.runtime.snapshot()).toEqual(snap);
    expect(events.map((e) => e.type)).toEqual(["runtime:restored", "runtime:restored"]);
  });

  it("restore replaces the overlay completely", () => {
    const atlas = load();
    atlas.map("archipelago").objects.create(marker("old", [1, 1]));
    atlas.map("harbor-town").layers.setVisible(atlas.map("harbor-town").layers.list()[0]!.id, false);
    atlas.runtime.restore({ schemaVersion: 1, kind: "atlas-runtime-state", maps: {} });
    expect(atlas.runtime.snapshot().maps).toEqual({});
  });

  it("rejects invalid states atomically and warns about orphans", () => {
    const warn = vi.fn();
    const atlas = load({ logger: { debug() {}, info() {}, warn, error() {} } });
    atlas.map("archipelago").objects.create(marker("keep", [1, 1]));
    const before = atlas.runtime.snapshot();
    expect(atlas.runtime.restore("not json")[0]?.code).toBe("ATLAS_SCHEMA_INVALID");
    expect(
      atlas.runtime.restore({ schemaVersion: 1, kind: "atlas-runtime-state", maps: { nowhere: {} } })[0]?.code,
    ).toBe("ATLAS_MAP_UNKNOWN");
    expect(
      atlas.runtime
        .restore({
          schemaVersion: 1,
          kind: "atlas-runtime-state",
          maps: { archipelago: { objects: [mutable(marker("eastport", [1, 1]))] } },
        })
        .map((d) => d.code),
    ).toContain("ATLAS_ID_DUPLICATE");
    expect(atlas.runtime.snapshot()).toEqual(before);

    const orphans = atlas.runtime.restore({
      schemaVersion: 1,
      kind: "atlas-runtime-state",
      maps: {
        archipelago: {
          overrides: { ghost: { visible: false }, eastport: { state: "current" } },
          layers: { phantom: { visible: false }, paths: {} },
        },
      },
    });
    expect(orphans.map((d) => [d.severity, d.code])).toEqual([
      ["warning", "ATLAS_REF_ORPHANED"],
      ["warning", "ATLAS_REF_ORPHANED"],
    ]);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(atlas.runtime.snapshot().maps).toEqual({ archipelago: { overrides: { eastport: { state: "current" } } } });
  });

  it("clears one map or all", () => {
    const atlas = load();
    const events = record(atlas);
    atlas.map("archipelago").objects.create(marker("a", [1, 1]));
    atlas.map("harbor-town").objects.create(marker("b", [1, 1]));
    atlas.runtime.clear("archipelago");
    expect(Object.keys(atlas.runtime.snapshot().maps)).toEqual(["harbor-town"]);
    atlas.runtime.clear();
    expect(atlas.runtime.snapshot().maps).toEqual({});
    expect(code(() => atlas.runtime.clear("nope"))).toBe("ATLAS_MAP_UNKNOWN");
    expect(events.filter((e) => e.type === "runtime:cleared")).toEqual([
      { type: "runtime:cleared", map: "archipelago" },
      { type: "runtime:cleared" },
    ]);
  });

  it("expires due objects across maps", () => {
    const atlas = load();
    const events = record(atlas);
    atlas.map("archipelago").objects.create(marker("b", [1, 1], { lifecycle: { expiresAt: 10 } }));
    atlas.map("archipelago").objects.create(marker("a", [1, 1], { lifecycle: { expiresAt: 5 } }));
    atlas.map("archipelago").objects.create(marker("c", [1, 1], { lifecycle: { createdAt: 1 } }));
    atlas.map("harbor-town").objects.create(marker("d", [1, 1], { lifecycle: { expiresAt: 3 } }));
    expect(atlas.runtime.expire(4)).toEqual(["d"]);
    expect(atlas.runtime.expire(10)).toEqual(["a", "b"]);
    expect(atlas.runtime.expire(1e9)).toEqual([]);
    expect(
      atlas
        .map("archipelago")
        .objects.list({ origin: "dynamic" })
        .map((o) => o.id),
    ).toEqual(["c"]);
    expect(events.filter((e) => e.type === "object:expired").map((e) => `${e.map}/${e.id}`)).toEqual([
      "harbor-town/d",
      "archipelago/a",
      "archipelago/b",
    ]);
    expect(code(() => atlas.runtime.expire(Number.NaN))).toBe("ATLAS_ARGUMENT_INVALID");
  });
});

describe("events and merged state", () => {
  it("dispatches to typed and wildcard listeners and isolates listener errors", () => {
    const error = vi.fn();
    const atlas = load({ logger: { debug() {}, info() {}, warn() {}, error } });
    const seen: string[] = [];
    atlas.on("object:created", () => {
      throw new Error("boom");
    });
    const off = atlas.on("object:created", (e) => seen.push(`typed:${e.id}`));
    atlas.on("*", (e) => seen.push(`all:${e.type}`));
    atlas.map("archipelago").objects.create(marker("a", [1, 1]));
    off();
    atlas.map("archipelago").objects.create(marker("b", [1, 1]));
    expect(seen).toEqual(["typed:a", "all:object:created", "all:object:created"]);
    expect(error).toHaveBeenCalledTimes(2);
  });

  it("merges definition and overlay in state() with stable identities", () => {
    const atlas = load();
    const s1 = atlas.state();
    expect(atlas.state()).toBe(s1);
    const m = atlas.map("archipelago");
    expect(m.view()).toBe(m.definition());
    m.objects.create(marker("beacon", [610, 420]));
    m.objects.setVisible("southwatch", false);
    m.layers.setVisible("paths", false);
    const s2 = atlas.state();
    expect(s2).not.toBe(s1);
    const arch = s2.maps.find((x) => x.id === "archipelago")!;
    expect(arch.objects.map((o) => o.id)).toContain("beacon");
    expect(arch.objects.find((o) => o.id === "southwatch")?.visible).toBe(false);
    expect(arch.layers.find((l) => l.id === "paths")?.visible).toBe(false);
    // Untouched maps keep their identity.
    expect(s2.maps[1]).toBe(s1.maps[1]);
    // Export stays definition-only.
    const exported = atlas.exportProject();
    expect(exported.maps[0]!.objects.map((o) => o.id)).not.toContain("beacon");
  });

  it("connectAtlas pushes the merged state into a view until stopped", () => {
    const atlas = load();
    const states: unknown[] = [];
    const stop = connectAtlas({ setState: (s) => states.push(s) }, atlas);
    atlas.map("archipelago").objects.create(marker("a", [1, 1]));
    stop();
    atlas.map("archipelago").objects.remove("a");
    expect(states).toHaveLength(2);
    expect((states[1] as ReturnType<Atlas["state"]>).maps[0]!.objects.map((o) => o.id)).toContain("a");
  });

  it("runs its self-test", () => {
    const report = createAtlas().selfTest();
    expect(report.ok).toBe(true);
    expect(report.checks.some((c) => c.module === "runtime")).toBe(true);
  });
});
