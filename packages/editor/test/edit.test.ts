import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  applyOperations,
  type Geometry,
  type MapDefinition,
  type Operation,
  type ProjectState,
} from "atlas-kartographer";
import {
  formatPoints,
  gridStep,
  inRect,
  insertVertex,
  midpoints,
  moveVertex,
  parsePoints,
  polygonOf,
  removeVertex,
  snap,
  translateGeometry,
  vertices,
} from "../src/edit/geometry.js";
import {
  assetPath,
  createArea,
  createLayer,
  createObject,
  createRegion,
  filterItems,
  itemOf,
  moveLayer,
  objectTypesFor,
  removeItem,
  setBackground,
  setGeometry,
  slugify,
  uniqueId,
  usedIds,
} from "../src/edit/ops.js";
import { loadFromBundle, newProject, planSave, saveToSource, type ProjectSnapshot } from "../src/project/snapshot.js";
import { directorySource } from "../src/project/source.js";
import { EditorStore, HISTORY_LIMIT } from "../src/store.js";
import { parseMetadata } from "../src/ui/panels.js";
import { FakeDirectory } from "./helpers/fake-fs.js";

const bundle = readFileSync(
  fileURLToPath(new URL("../src/examples/neutral-archipelago.bundle.json", import.meta.url)),
  "utf8",
);
function example(): ProjectSnapshot {
  const r = loadFromBundle(bundle);
  if (!r.ok) throw new Error("example does not load");
  return r.snapshot;
}
const empty = () =>
  newProject({ id: "leer", name: "Leer", map: { id: "welt", name: "Welt", width: 1000, height: 500 } });
const map = (state: ProjectState, id = state.maps[0]!.id): MapDefinition => state.maps.find((m) => m.id === id)!;
function apply(state: ProjectState, ops: readonly Operation[]): ProjectState {
  const r = applyOperations(state, ops);
  if (!r.ok) throw new Error(r.error.message);
  return r.state;
}

const square: Geometry = {
  type: "Polygon",
  coordinates: [
    [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
      [0, 0],
    ],
  ],
};
const line: Geometry = {
  type: "LineString",
  coordinates: [
    [0, 0],
    [10, 0],
    [20, 5],
  ],
};

describe("editor geometry helpers", () => {
  it("rounds to a grid that fits the map", () => {
    expect(gridStep({ x: 0, y: 0, width: 1000, height: 600 })).toBe(0.1);
    expect(gridStep({ x: 0, y: 0, width: 50, height: 20 })).toBe(0.001);
    expect(gridStep({ x: 0, y: 0, width: 0, height: 0 })).toBeGreaterThan(0);
    expect(snap(12.345, 0.1)).toBe(12.3);
    expect(snap(0.1 + 0.2, 0.1)).toBe(0.3);
    expect(snap(1234, 10)).toBe(1230);
  });

  it("moves whole geometries", () => {
    expect(translateGeometry({ type: "Point", coordinates: [1, 2] }, 0.25, -1, 0.1)).toEqual({
      type: "Point",
      coordinates: [1.3, 1],
    });
    expect(translateGeometry(line, 1, 1, 1).coordinates).toEqual([
      [1, 1],
      [11, 1],
      [21, 6],
    ]);
    const moved = translateGeometry(square, 5, 5, 1);
    expect(moved.type === "Polygon" && moved.coordinates[0]![0]).toEqual([5, 5]);
  });

  it("lists vertices and midpoints (closing point excluded)", () => {
    expect(vertices({ type: "Point", coordinates: [3, 4] })).toEqual([{ ref: { ring: 0, index: 0 }, point: [3, 4] }]);
    expect(vertices(line)).toHaveLength(3);
    expect(vertices(square)).toHaveLength(4);
    expect(midpoints({ type: "Point", coordinates: [3, 4] })).toEqual([]);
    expect(midpoints(line).map((m) => m.point)).toEqual([
      [5, 0],
      [15, 2.5],
    ]);
    expect(midpoints(square)).toHaveLength(4);
  });

  it("edits vertices and keeps polygon rings closed", () => {
    const g = moveVertex(square, { ring: 0, index: 0 }, [-1, -1]);
    expect(g?.type === "Polygon" && g.coordinates[0]).toEqual([
      [-1, -1],
      [10, 0],
      [10, 10],
      [0, 10],
      [-1, -1],
    ]);
    expect(moveVertex({ type: "Point", coordinates: [0, 0] }, { ring: 0, index: 0 }, [2, 2])).toEqual({
      type: "Point",
      coordinates: [2, 2],
    });
    expect(moveVertex({ type: "Point", coordinates: [0, 0] }, { ring: 0, index: 1 }, [2, 2])).toBeNull();
    expect(moveVertex(line, { ring: 0, index: 3 }, [0, 0])).toBeNull();
    expect(moveVertex(line, { ring: 1, index: 0 }, [0, 0])).toBeNull();
    expect(moveVertex(square, { ring: 2, index: 0 }, [0, 0])).toBeNull();

    const inserted = insertVertex(square, { ring: 0, index: 3 }, [0, 5]);
    expect(inserted?.type === "Polygon" && inserted.coordinates[0]).toHaveLength(6);
    expect(insertVertex(line, { ring: 0, index: 0 }, [5, 1])?.coordinates).toHaveLength(4);
    expect(insertVertex(line, { ring: 0, index: 2 }, [5, 1])).toBeNull();
    expect(insertVertex({ type: "Point", coordinates: [0, 0] }, { ring: 0, index: 0 }, [1, 1])).toBeNull();

    expect(removeVertex(square, { ring: 0, index: 1 })?.coordinates[0]).toHaveLength(4);
    expect(removeVertex(removeVertex(square, { ring: 0, index: 1 })!, { ring: 0, index: 0 })).toBeNull();
    expect(removeVertex(line, { ring: 0, index: 1 })?.coordinates).toHaveLength(2);
    expect(
      removeVertex(
        {
          type: "LineString",
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        },
        { ring: 0, index: 0 },
      ),
    ).toBeNull();
    expect(removeVertex(line, { ring: 0, index: 9 })).toBeNull();
  });

  it("builds polygons and tests rectangles", () => {
    expect(
      polygonOf([
        [0, 0],
        [1, 0],
        [1, 1],
      ]).coordinates[0],
    ).toEqual([
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
    ]);
    expect(inRect([5, 5], { x: 0, y: 0, width: 10, height: 10 })).toBe(true);
    expect(inRect([10, 10], { x: 0, y: 0, width: 10, height: 10 })).toBe(true);
    expect(inRect([11, 5], { x: 0, y: 0, width: 10, height: 10 })).toBe(false);
  });

  it("formats and parses coordinate text", () => {
    for (const g of [{ type: "Point", coordinates: [1.5, -2] } as Geometry, line, square]) {
      expect(parsePoints(g.type, formatPoints(g))).toEqual(g);
    }
    const twoRings: Geometry = {
      type: "Polygon",
      coordinates: [
        square.coordinates[0] as never,
        [
          [2, 2],
          [4, 2],
          [4, 4],
          [2, 2],
        ],
      ],
    };
    expect(formatPoints(twoRings)).toContain("\n\n");
    expect(parsePoints("Polygon", formatPoints(twoRings))).toEqual(twoRings);
    expect(parsePoints("Point", "3; 4")).toEqual({ type: "Point", coordinates: [3, 4] });
    expect(parsePoints("Point", "1, 2\n3, 4")).toBeNull();
    expect(parsePoints("LineString", "1, 2")).toBeNull();
    expect(parsePoints("Polygon", "0, 0\n1, 1")).toBeNull();
    expect(parsePoints("LineString", "1, 2\nx, 4")).toBeNull();
  });
});

describe("editor operation builders", () => {
  it("makes ids", () => {
    expect(slugify("Neue Straße – Nord")).toBe("neue-strasse-nord");
    expect(slugify("Île d'Or")).toBe("ile-d-or");
    expect(slugify("42 Docks", "item")).toBe("item-42-docks");
    expect(slugify("!!!", "item")).toBe("item");
    expect(uniqueId("a", new Set(["a", "a-2"]))).toBe("a-3");
    expect(uniqueId("b", new Set(["a"]))).toBe("b");
    const ids = usedIds(example().state);
    expect(ids.has("eastport") && ids.has("archipelago") && ids.has("places")).toBe(true);
  });

  it("creates objects with matching types, layers and regions", () => {
    const state = example().state;
    expect(objectTypesFor(state, "LineString").map((t) => t.id)).toEqual(["path"]);
    const marker = createObject(state, "archipelago", { type: "Point", coordinates: [760, 260] }, { type: "waypoint" });
    expect(marker.ops).toHaveLength(1);
    const value = (marker.ops[0] as Extract<Operation, { op: "object.create" }>).value;
    expect(value).toMatchObject({ type: "waypoint", region: "east", layer: "places", name: "Waypoint 2" });
    const next = apply(state, marker.ops);
    expect(map(next).objects.some((o) => o.id === marker.id)).toBe(true);
    // second one gets a new id
    expect(createObject(next, "archipelago", { type: "Point", coordinates: [1, 1] }, { type: "waypoint" }).id).not.toBe(
      marker.id,
    );

    const path = createObject(state, "archipelago", line, { layer: "areas", name: "Neuer Weg" });
    expect((path.ops[0] as Extract<Operation, { op: "object.create" }>).value).toMatchObject({
      id: "neuer-weg",
      type: "path",
      layer: "areas",
      name: "Neuer Weg",
    });
    expect(() => createObject(state, "archipelago", line, { type: "settlement" })).toThrow(/does not allow/);
    expect(() => createObject(state, "nowhere", line)).toThrow(/Unknown map/);
  });

  it("creates default types in projects without types", () => {
    const state = empty().state;
    const marker = createObject(state, "welt", { type: "Point", coordinates: [10, 10] });
    expect(marker.ops.map((o) => o.op)).toEqual(["objectType.upsert", "object.create"]);
    let next = apply(state, marker.ops);
    expect(next.project.objectTypes?.[0]).toMatchObject({ id: "marker", geometry: ["Point"] });
    expect(map(next).objects[0]).toMatchObject({ id: "marker", layer: "main", name: "Marker 1" });
    const lineObject = createObject(next, "welt", line);
    expect(lineObject.ops.map((o) => o.op)).toEqual(["objectType.upsert", "object.create"]);
    next = apply(next, lineObject.ops);
    const polygon = createObject(next, "welt", square);
    expect((polygon.ops[0] as { value: { id: string } }).value.id).toBe("shape");

    const area = createArea(state, "welt", [
      [0, 0],
      [10, 0],
      [10, 10],
    ]);
    expect(area.ops.map((o) => o.op)).toEqual(["areaType.upsert", "area.create"]);
    const withArea = apply(state, area.ops);
    expect(map(withArea).areas[0]).toMatchObject({ id: "area", type: "area", name: "Gebiet 1" });
    expect(
      createArea(withArea, "welt", [
        [0, 0],
        [5, 0],
        [5, 5],
      ]).ops,
    ).toHaveLength(1);
    expect(() =>
      createArea(
        state,
        "welt",
        [
          [0, 0],
          [5, 0],
          [5, 5],
        ],
        { type: "nope" },
      ),
    ).toThrow(/Unknown area type/);
  });

  it("finds, removes and reshapes items", () => {
    const m = map(example().state);
    expect(itemOf(m, "eastport")?.kind).toBe("object");
    expect(itemOf(m, "reef")?.kind).toBe("area");
    expect(itemOf(m, "east")?.kind).toBe("region");
    expect(itemOf(m, "nope")).toBeNull();
    expect(removeItem(m, "reef")).toEqual({ op: "area.remove", map: "archipelago", id: "reef" });
    expect(removeItem(m, "nope")).toBeNull();
    expect(setGeometry(m, "eastport", { type: "Point", coordinates: [1, 1] })?.op).toBe("object.update");
    expect(setGeometry(m, "reef", square)?.op).toBe("area.update");
    expect(setGeometry(m, "reef", line)).toBeNull();
    expect(setGeometry(m, "east", square)).toBeNull();
  });

  it("manages layers", () => {
    const state = example().state;
    const created = createLayer(state, "archipelago");
    const next = apply(state, created.ops);
    const layer = map(next).layers.find((l) => l.id === created.id)!;
    expect(layer.order).toBe(Math.max(...map(state).layers.map((l) => l.order)) + 1);
    expect(createLayer(state, "archipelago", "Places").id).toBe("places-2");

    const m = map(state);
    const [bottom, , top] = [...m.layers].sort((a, b) => a.order - b.order);
    expect(moveLayer(m, top!.id, 1)).toEqual([]);
    expect(moveLayer(m, bottom!.id, -1)).toEqual([]);
    const up = apply(state, moveLayer(m, bottom!.id, 1));
    const sorted = [...map(up).layers].sort((a, b) => a.order - b.order).map((l) => l.id);
    expect(sorted[1]).toBe(bottom!.id);
    // equal orders still swap
    const same = apply(
      state,
      m.layers.map((l) => ({ op: "layer.update", map: m.id, id: l.id, set: { order: 0 } }) as Operation),
    );
    const moved = moveLayer(map(same), m.layers[0]!.id, 1);
    expect(moved).toHaveLength(2);
    apply(same, moved);
  });

  it("creates regions and background images", () => {
    const state = example().state;
    const region = createRegion(state, "archipelago", "Ferne Inseln", { x: 1000, y: 0, width: 400, height: 600 }, true);
    const next = apply(state, region.ops);
    expect(map(next).bounds.width).toBe(1400);
    expect(region.id).toBe("ferne-inseln");
    expect(() => createRegion(state, "nowhere", "x", { x: 0, y: 0, width: 1, height: 1 }, false)).toThrow();

    expect(assetPath("Karte Süd.PNG", [])).toBe("assets/karte-sud.png");
    expect(assetPath("map.png", ["assets/map.png", "assets/map-2.png"])).toBe("assets/map-3.png");
    expect(assetPath("notes.txt", [])).toBeNull();
    expect(assetPath("noextension", [])).toBeNull();
    const op = setBackground(map(next), "ferne-inseln", "assets/far.png", 800, 1200);
    const withBg = apply(next, [op]);
    expect(map(withBg).regions.find((r) => r.id === "ferne-inseln")?.background).toEqual({
      asset: "assets/far.png",
      width: 800,
      height: 1200,
      placement: { type: "rect", bounds: { x: 1000, y: 0, width: 400, height: 600 } },
    });
    expect(() => setBackground(map(next), "nope", "a.png", 1, 1)).toThrow();
  });

  it("filters objects and areas", () => {
    const m = map(example().state);
    expect(filterItems(m, {}).objects).toHaveLength(m.objects.length);
    expect(filterItems(m, { query: "PORT" }).objects.map((o) => o.id)).toEqual(["eastport", "route-north-east"]);
    expect(filterItems(m, { type: "hazard" }).objects).toEqual([]);
    expect(filterItems(m, { type: "hazard" }).areas.map((a) => a.id)).toEqual(["reef", "storm-belt"]);
    expect(filterItems(m, { query: "settle" }).objects.length).toBeGreaterThan(1);
  });

  it("parses metadata text", () => {
    expect(parseMetadata("")).toBeNull();
    expect(parseMetadata('{"a": 1}')).toEqual({ a: 1 });
    expect(parseMetadata("[1]")).toBeUndefined();
    expect(parseMetadata("{")).toBeUndefined();
  });
});

describe("editor undo and redo", () => {
  it("records steps with their inverses", () => {
    const store = new EditorStore();
    store.open({ snapshot: example(), source: null, name: "x" });
    expect(store.canUndo || store.canRedo).toBe(false);
    expect(store.undo()).toBeNull();
    expect(store.redo()).toBeNull();
    const before = store.revision;
    const created = createObject(store.state!, "archipelago", { type: "Point", coordinates: [100, 100] });
    expect(store.apply(created.ops, "anlegen").ok).toBe(true);
    store.select(created.id);
    store.apply([{ op: "object.update", map: "archipelago", id: created.id, set: { name: "Neu" } }], "umbenennen");
    expect(store.undoLabel).toBe("umbenennen");
    expect(store.undo()).toBe("umbenennen");
    expect(store.redoLabel).toBe("umbenennen");
    expect(store.undo()).toBe("anlegen");
    expect(store.revision).toBe(before);
    expect(store.selection).toBeNull(); // the selected object is gone
    expect(store.redo()).toBe("anlegen");
    expect(map(store.state!).objects.some((o) => o.id === created.id)).toBe(true);
    // a new step drops the redo stack
    store.apply([{ op: "map.update", map: "archipelago", set: { name: "X" } }], "karte");
    expect(store.canRedo).toBe(false);
    // failed and empty steps are not recorded
    expect(store.apply([{ op: "object.remove", map: "archipelago", id: "nope" }], "fehler").ok).toBe(false);
    store.apply([{ op: "map.update", map: "archipelago", set: { name: "X" } }], "nichts");
    expect(store.undoLabel).toBe("karte");
  });

  it("keeps a bounded history and clears it on open", () => {
    const store = new EditorStore();
    store.open({ snapshot: example(), source: null, name: "x" });
    for (let i = 0; i <= HISTORY_LIMIT; i++)
      store.apply([{ op: "map.update", map: "archipelago", set: { name: `n${i}` } }], `${i}`);
    let undone = 0;
    while (store.undo() !== null) undone++;
    expect(undone).toBe(HISTORY_LIMIT);
    store.open({ snapshot: example(), source: null, name: "x" });
    expect(store.canRedo).toBe(false);
    store.close();
    expect(store.canUndo).toBe(false);
    expect(() => store.apply([], "")).toThrow(/No project/);
  });
});

describe("editor image import", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

  it("saves new referenced images with the project", async () => {
    const dir = new FakeDirectory("p");
    const source = directorySource(dir);
    const first = await saveToSource(source, empty(), empty().state, { full: true });
    const store = new EditorStore();
    store.open({ snapshot: first.snapshot, source, name: "p" });
    expect(store.dirty).toBe(false);
    store.apply(createRegion(store.state!, "welt", "Mitte", { x: 0, y: 0, width: 1000, height: 500 }, false).ops, "r");
    store.addAsset("assets/mitte.png", png);
    store.addAsset("assets/unused.png", png);
    expect(store.diagnostics.some((d) => d.code === "ATLAS_ASSET_MISSING")).toBe(false);
    store.apply([setBackground(map(store.state!), "mitte", "assets/mitte.png", 2, 1)], "bg");
    const plan = planSave(store.project!.snapshot, store.state!, store.assets);
    expect(plan.assets).toEqual(["assets/mitte.png"]);
    expect(store.dirty).toBe(true);

    const saved = await saveToSource(source, store.project!.snapshot, store.state!, { assets: store.assets });
    expect(saved.written[0]).toBe("assets/mitte.png");
    expect(dir.bytes("assets/mitte.png")).toEqual(png);
    expect(dir.bytes("assets/unused.png")).toBeUndefined();
    store.saved(saved.snapshot, source, saved.written);
    expect(store.dirty).toBe(false);
    expect(planSave(saved.snapshot, store.state!, store.assets).assets).toEqual([]);
  });

  it("does not overwrite an image that appeared on disk", async () => {
    const dir = new FakeDirectory("p");
    const source = directorySource(dir);
    const first = await saveToSource(source, empty(), empty().state, { full: true });
    let state = apply(
      first.snapshot.state,
      createRegion(first.snapshot.state, "welt", "Mitte", { x: 0, y: 0, width: 10, height: 10 }, false).ops,
    );
    state = apply(state, [setBackground(map(state), "mitte", "assets/a.png", 1, 1)]);
    dir.put("assets/a.png", new Uint8Array([9]));
    const assets = new Map([["assets/a.png", png]]);
    await expect(saveToSource(source, first.snapshot, state, { assets })).rejects.toMatchObject({
      code: "ATLAS_REVISION_CONFLICT",
      details: { files: ["assets/a.png"] },
    });
    await saveToSource(source, first.snapshot, state, { assets, force: true });
    expect(dir.bytes("assets/a.png")).toEqual(png);
  });
});
