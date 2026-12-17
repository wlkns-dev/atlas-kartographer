import { describe, expect, it } from "vitest";
import {
  applyOperations,
  computeRevision,
  validateOperation,
  type Operation,
  type ProjectState,
} from "atlas-kartographer";
import { loadExample, mutable } from "./helpers/examples.js";

const deepFreeze = <T>(v: T): T => {
  if (v && typeof v === "object") {
    Object.freeze(v);
    for (const x of Object.values(v)) deepFreeze(x);
  }
  return v;
};
const base = (): ProjectState => deepFreeze(loadExample().state);
const ok = (state: ProjectState, ops: Operation[]) => {
  const r = applyOperations(state, ops);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r;
};
const failure = (state: ProjectState, ops: unknown[], options = {}) => {
  const r = applyOperations(state, ops as Operation[], options);
  if (r.ok) throw new Error("expected failure");
  return r;
};
const map = (s: ProjectState, id = "archipelago") => s.maps.find((m) => m.id === id)!;

const point = (x: number, y: number) => ({ type: "Point" as const, coordinates: [x, y] as [number, number] });

/** One representative operation per type, all valid against the example. */
const SAMPLES: Record<string, Operation[]> = {
  "project.update": [{ op: "project.update", set: { name: "Renamed", description: null } }],
  "objectType.upsert (new)": [{ op: "objectType.upsert", value: { id: "wreck", name: "Wreck", geometry: ["Point"] } }],
  "objectType.upsert (replace)": [
    { op: "objectType.upsert", value: { id: "building", name: "House", geometry: ["Point", "Polygon"] } },
  ],
  "areaType.upsert": [{ op: "areaType.upsert", value: { id: "shoal", name: "Shoal" } }],
  "style.upsert (new)": [{ op: "style.upsert", id: "wreck", value: { marker: { fill: "#333333" } } }],
  "style.upsert (replace)": [{ op: "style.upsert", id: "path", value: { line: { stroke: "#000000" } } }],
  "map.create": [
    { op: "map.create", value: { id: "cave", name: "Cave", bounds: { x: 0, y: 0, width: 100, height: 100 } } },
  ],
  "map.update": [{ op: "map.update", map: "archipelago", set: { name: "The Archipelago" } }],
  "region.create (extends bounds)": [
    {
      op: "region.create",
      map: "archipelago",
      value: { id: "far-east", name: "Far East", bounds: { x: 1000, y: 0, width: 200, height: 600 } },
    },
  ],
  "region.update": [{ op: "region.update", map: "archipelago", id: "west", set: { name: "West" } }],
  "layer.create": [{ op: "layer.create", map: "archipelago", value: { id: "labels", name: "Labels", order: 9 } }],
  "layer.update": [{ op: "layer.update", map: "archipelago", id: "places", set: { visible: false } }],
  "object.create": [
    {
      op: "object.create",
      map: "archipelago",
      value: { id: "wreck-1", type: "waypoint", name: "Wreck", geometry: point(100, 100) },
    },
  ],
  "object.update": [{ op: "object.update", map: "archipelago", id: "eastport", set: { name: "Port", region: null } }],
  "object.remove": [{ op: "object.remove", map: "archipelago", id: "southwatch" }],
  "area.update": [{ op: "area.update", map: "archipelago", id: "reef", set: { name: "Coral Reef" } }],
  "area.remove": [{ op: "area.remove", map: "archipelago", id: "storm-belt" }],
  "map.remove (child map)": [
    { op: "object.update", map: "archipelago", id: "northhaven", set: { links: null } },
    { op: "map.remove", map: "harbor-town" },
  ],
};

describe("applyOperations", () => {
  it.each(Object.entries(SAMPLES))(
    "%s: applies, never mutates the input, and its inverse restores the revision",
    (_n, ops) => {
      const state = base();
      const before = JSON.stringify(state);
      const r = ok(state, ops);
      expect(JSON.stringify(state)).toBe(before);
      expect(r.previousRevision).toBe(computeRevision(state));
      expect(r.revision).not.toBe(r.previousRevision);
      expect(r.changes.length).toBeGreaterThan(0);
      const undo = ok(r.state, [...r.inverse]);
      expect(undo.revision).toBe(r.previousRevision);
    },
  );

  it("applies a batch in order and undoes it as a whole", () => {
    const state = base();
    const r = ok(state, [
      { op: "layer.create", map: "archipelago", value: { id: "labels", name: "Labels", order: 9 } },
      {
        op: "object.create",
        map: "archipelago",
        value: { id: "w", type: "waypoint", name: "w", geometry: point(1, 1), layer: "labels" },
      },
      { op: "object.update", map: "archipelago", id: "w", set: { name: "W" } },
    ]);
    expect(map(r.state).objects.find((o) => o.id === "w")?.name).toBe("W");
    expect(r.inverse.map((o) => o.op)).toEqual(["object.update", "object.remove", "layer.remove"]);
    expect(ok(r.state, [...r.inverse]).revision).toBe(r.previousRevision);
  });

  it("is atomic: a failing operation leaves nothing applied", () => {
    const state = base();
    const r = failure(state, [
      { op: "object.update", map: "archipelago", id: "eastport", set: { name: "X" } },
      { op: "object.update", map: "archipelago", id: "nowhere", set: { name: "Y" } },
    ]);
    expect(r.failedIndex).toBe(1);
    expect(r.error.code).toBe("ATLAS_OBJECT_UNKNOWN");
    expect(r.error.hint).toContain("eastport");
    expect(map(state).objects.find((o) => o.id === "eastport")?.name).toBe("Eastport");
  });

  it("skips no-op changes", () => {
    const r = ok(base(), [
      { op: "object.update", map: "archipelago", id: "eastport", set: { name: "Eastport" } },
      { op: "objectType.upsert", value: mutable(base().project.objectTypes![0]) },
      { op: "style.upsert", id: "path", value: mutable(base().project.styles!["path"]) },
      { op: "map.update", map: "archipelago", set: { name: map(base()).name } },
      { op: "project.update", set: { name: base().project.name } },
    ]);
    expect(r.changes).toEqual([]);
    expect(r.inverse).toEqual([]);
    expect(r.revision).toBe(r.previousRevision);
  });

  it("echoes dryRun and still computes the full result", () => {
    const r = ok(base(), SAMPLES["object.remove"]!);
    expect(r.dryRun).toBe(false);
    const d = applyOperations(base(), SAMPLES["object.remove"]!, { dryRun: true });
    expect(d.ok && d.dryRun && d.revision).toBe(r.revision);
  });

  it("checks expectedRevision", () => {
    const state = base();
    expect(applyOperations(state, [], { expectedRevision: computeRevision(state) }).ok).toBe(true);
    const r = failure(state, [], { expectedRevision: "r-00000000000000" });
    expect(r.error.code).toBe("ATLAS_REVISION_CONFLICT");
    expect(r.error.details).toEqual({ expected: "r-00000000000000", actual: computeRevision(state) });
  });

  it("rejects structurally invalid operations with path and hint", () => {
    const r = failure(base(), [
      SAMPLES["map.update"]![0],
      { op: "object.update", map: "archipelago", id: "eastport", set: { nmae: "X" } },
    ]);
    expect(r.error.code).toBe("ATLAS_SCHEMA_INVALID");
    expect(r.failedIndex).toBe(1);
    expect(r.diagnostics[0]?.path).toBe("/operations/1/set/nmae");
    expect(r.diagnostics[0]?.hint).toContain("name");
    expect(validateOperation({ op: "object.move" }).length).toBeGreaterThan(0);
  });

  describe("reference errors", () => {
    it.each<[string, unknown, string]>([
      ["unknown map", { op: "object.remove", map: "nope", id: "x" }, "ATLAS_MAP_UNKNOWN"],
      ["unknown map (map.update)", { op: "map.update", map: "nope", set: {} }, "ATLAS_MAP_UNKNOWN"],
      ["unknown map (map.remove)", { op: "map.remove", map: "nope" }, "ATLAS_MAP_UNKNOWN"],
      ["unknown object", { op: "object.remove", map: "archipelago", id: "nope" }, "ATLAS_OBJECT_UNKNOWN"],
      ["unknown region", { op: "region.update", map: "archipelago", id: "nope", set: {} }, "ATLAS_REF_UNKNOWN"],
      ["unknown layer", { op: "layer.remove", map: "archipelago", id: "nope" }, "ATLAS_REF_UNKNOWN"],
      ["unknown area", { op: "area.remove", map: "archipelago", id: "nope" }, "ATLAS_REF_UNKNOWN"],
      ["unknown object type", { op: "objectType.remove", id: "nope" }, "ATLAS_REF_UNKNOWN"],
      ["unknown area type", { op: "areaType.remove", id: "nope" }, "ATLAS_REF_UNKNOWN"],
      ["unknown style", { op: "style.remove", id: "nope" }, "ATLAS_REF_UNKNOWN"],
      [
        "duplicate object",
        {
          op: "object.create",
          map: "archipelago",
          value: { id: "eastport", type: "waypoint", name: "E", geometry: point(1, 1) },
        },
        "ATLAS_ID_DUPLICATE",
      ],
      [
        "duplicate map",
        { op: "map.create", value: { id: "archipelago", name: "A", bounds: { x: 0, y: 0, width: 1, height: 1 } } },
        "ATLAS_ID_DUPLICATE",
      ],
      [
        "duplicate map file",
        {
          op: "map.create",
          value: { id: "other", name: "A", bounds: { x: 0, y: 0, width: 1, height: 1 } },
          file: "maps/archipelago.map.json",
        },
        "ATLAS_ID_DUPLICATE",
      ],
    ])("%s", (_n, op, code) => {
      const r = failure(base(), [op]);
      expect(r.error.code).toBe(code);
      expect(r.failedIndex).toBe(0);
    });
  });

  describe("validation of the result", () => {
    it("rejects operations that introduce errors and attributes them", () => {
      const r = failure(base(), [
        SAMPLES["map.update"]![0],
        { op: "object.update", map: "archipelago", id: "eastport", set: { type: "unicorn" } },
      ]);
      expect(r.error.code).toBe("ATLAS_VALIDATION_FAILED");
      expect(r.failedIndex).toBe(1);
      expect(r.diagnostics.every((d) => d.severity === "error")).toBe(true);
      expect(r.diagnostics[0]?.id).toBe("eastport");
    });

    it("attributes errors on a removed entity to the removing operation", () => {
      const r = failure(base(), [SAMPLES["map.update"]![0], { op: "layer.remove", map: "archipelago", id: "places" }]);
      expect(r.error.code).toBe("ATLAS_VALIDATION_FAILED");
      expect(r.failedIndex).toBe(1);
    });

    it("can be disabled", () => {
      const r = applyOperations(
        base(),
        [{ op: "object.update", map: "archipelago", id: "eastport", set: { type: "unicorn" } }],
        {
          validate: "none",
        },
      );
      expect(r.ok && r.diagnostics).toEqual([]);
    });

    it("does not block on pre-existing errors, so broken projects can be repaired", () => {
      const broken = mutable(base());
      broken.maps[0].objects.find((o: { id: string }) => o.id === "eastport").type = "unicorn";
      expect(ok(broken, SAMPLES["map.update"]!).diagnostics.some((d) => d.severity === "error")).toBe(true);
      const fixed = ok(broken, [
        { op: "object.update", map: "archipelago", id: "eastport", set: { type: "settlement" } },
      ]);
      expect(fixed.diagnostics.some((d) => d.severity === "error")).toBe(false);
    });
  });

  describe("specifics", () => {
    it("map.create fills defaults and registers the file", () => {
      const r = ok(base(), SAMPLES["map.create"]!);
      const cave = map(r.state, "cave");
      expect(cave.layers).toEqual([{ id: "default", name: "Default", order: 0 }]);
      expect(cave.objects).toEqual([]);
      expect(r.state.project.maps.find((m) => m.id === "cave")?.file).toBe("maps/cave.map.json");
    });

    it("map.remove keeps the file name for undo", () => {
      const r = ok(base(), SAMPLES["map.remove (child map)"]!);
      expect(r.state.project.maps.some((m) => m.id === "harbor-town")).toBe(false);
      expect(r.inverse[0]).toMatchObject({ op: "map.create", file: "maps/harbor-town.map.json" });
      // Removing the map alone would leave a dangling link: the batch is rejected.
      const dangling = failure(base(), [{ op: "map.remove", map: "harbor-town" }]);
      expect(dangling.error.code).toBe("ATLAS_VALIDATION_FAILED");
      expect(dangling.failedIndex).toBe(0);
      expect(dangling.diagnostics[0]).toMatchObject({ code: "ATLAS_REF_UNKNOWN", id: "northhaven" });
    });

    it("region.create extends map bounds unless disabled", () => {
      const r = ok(base(), SAMPLES["region.create (extends bounds)"]!);
      expect(map(r.state).bounds).toEqual({ x: 0, y: 0, width: 1200, height: 600 });
      expect(r.changes.map((c) => c.kind)).toEqual(["region", "map"]);
      const op = { ...SAMPLES["region.create (extends bounds)"]![0]!, extendBounds: false } as Operation;
      expect(map(ok(base(), [op]).state).bounds).toEqual({ x: 0, y: 0, width: 1000, height: 600 });
    });

    it("patches delete keys with null and record before/after", () => {
      const r = ok(base(), SAMPLES["object.update"]!);
      const o = map(r.state).objects.find((x) => x.id === "eastport")!;
      expect(o.name).toBe("Port");
      expect("region" in o).toBe(false);
      expect(r.changes[0]).toMatchObject({ action: "update", kind: "object", map: "archipelago", id: "eastport" });
      expect(r.changes[0]?.before).toMatchObject({ region: "east" });
    });

    it("upsert of a type records create vs update", () => {
      expect(ok(base(), SAMPLES["objectType.upsert (new)"]!).changes[0]?.action).toBe("create");
      expect(ok(base(), SAMPLES["objectType.upsert (replace)"]!).changes[0]?.action).toBe("update");
    });
  });
});

describe("applyOperations edge cases", () => {
  it("attributes map content errors caused by project-level changes to that operation", () => {
    const r = failure(base(), [SAMPLES["map.update"]![0], { op: "objectType.remove", id: "settlement" }]);
    expect(r.error.code).toBe("ATLAS_VALIDATION_FAILED");
    expect(r.failedIndex).toBe(1);
  });

  it("map.remove of a map missing from the project list has no file in its inverse", () => {
    const broken = mutable(base());
    broken.project.maps = broken.project.maps.filter((m: { id: string }) => m.id !== "harbor-town");
    broken.maps[0].objects.find((o: { id: string }) => o.id === "northhaven").links = undefined;
    const r = ok(JSON.parse(JSON.stringify(broken)), [{ op: "map.remove", map: "harbor-town" }]);
    expect(r.inverse[0]).not.toHaveProperty("file");
  });

  it("removing types and styles from a project without such lists fails cleanly", () => {
    const bare = mutable(base());
    delete bare.project.objectTypes;
    delete bare.project.areaTypes;
    delete bare.project.styles;
    for (const op of [
      { op: "objectType.remove", id: "x" },
      { op: "areaType.remove", id: "x" },
      { op: "style.remove", id: "x" },
    ]) {
      const r = applyOperations(bare, [op as Operation], { validate: "none" });
      expect(!r.ok && r.error.code).toBe("ATLAS_REF_UNKNOWN");
      expect(!r.ok && r.error.hint).toBeUndefined();
    }
  });

  it("region.create inside the bounds does not touch them", () => {
    const r = ok(base(), [
      {
        op: "region.create",
        map: "archipelago",
        value: { id: "mid", name: "Mid", bounds: { x: 10, y: 10, width: 10, height: 10 } },
      },
    ]);
    expect(r.changes.map((c) => c.kind)).toEqual(["region"]);
    expect(r.inverse).toHaveLength(1);
  });

  it("reports unexpected failures on malformed state as ATLAS_INTERNAL", () => {
    const broken = mutable(base());
    delete broken.maps[0].objects;
    const r = failure(broken, [{ op: "object.remove", map: "archipelago", id: "eastport" }]);
    expect(r.error.code).toBe("ATLAS_INTERNAL");
    expect(r.failedIndex).toBe(0);
  });
});

describe("computeRevision", () => {
  it("depends on content only, not on array order, key order or $schema", () => {
    const a = loadExample().state;
    const b = mutable(a);
    b.maps.reverse();
    b.maps[0].objects.reverse();
    delete b.project.$schema;
    const o = b.maps[1].objects[0];
    b.maps[1].objects[0] = Object.fromEntries(Object.entries(o).reverse());
    expect(computeRevision(b)).toBe(computeRevision(a));
    b.maps[0].name += "!";
    expect(computeRevision(b)).not.toBe(computeRevision(a));
    expect(computeRevision(a)).toMatch(/^r-[0-9a-f]{14}$/);
  });
});
