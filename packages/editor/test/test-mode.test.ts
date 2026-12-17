import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { computeRevision } from "atlas-kartographer";
import { loadFromBundle, newProject } from "../src/project/snapshot.js";
import { TEST_TYPE, TestSession, toConstraints } from "../src/test-mode.js";

const bundle = readFileSync(
  fileURLToPath(new URL("../src/examples/neutral-archipelago.bundle.json", import.meta.url)),
  "utf8",
);
function example() {
  const r = loadFromBundle(bundle);
  if (!r.ok) throw new Error("example");
  return r.snapshot.state;
}

describe("editor test mode", () => {
  it("builds placement constraints from the form", () => {
    expect(toConstraints({})).toEqual({});
    expect(toConstraints({ regions: [], minDistance: 0 })).toEqual({});
    expect(
      toConstraints({
        regions: ["west"],
        inAreaTypes: ["land"],
        notInAreaTypes: ["hazard"],
        inAreas: ["reef"],
        notInAreas: ["isle-east"],
        minDistance: 25,
        minDistanceTypes: ["settlement"],
      }),
    ).toEqual({
      regions: ["west"],
      inAreaTypes: ["land"],
      notInAreaTypes: ["hazard"],
      inAreas: ["reef"],
      notInAreas: ["isle-east"],
      minDistanceToObjects: { distance: 25, types: ["settlement"], origin: "any" },
    });
    expect(toConstraints({ minDistance: 5 })).toEqual({ minDistanceToObjects: { distance: 5, origin: "any" } });
  });

  it("creates test objects only in its own overlay, reproducibly", () => {
    const state = example();
    const revision = computeRevision(state);
    const session = new TestSession(state, 7);
    expect(session.seed).toBe(7);
    const conditions = { notInAreaTypes: ["land"], minDistance: 40 };
    const r = session.generate("archipelago", conditions, { count: 6, type: "waypoint" }, "abc");
    expect(r.created).toHaveLength(6);
    expect(session.seed).toBe("abc");
    expect(r.attempts).toBeGreaterThanOrEqual(6);
    const objects = session.testObjects("archipelago");
    expect(objects.map((o) => o.name)).toEqual(["Test 1", "Test 2", "Test 3", "Test 4", "Test 5", "Test 6"]);
    expect(objects.every((o) => o.type === "waypoint" && o.layer === "places")).toBe(true);
    for (const o of objects) {
      const p = o.geometry.coordinates as [number, number];
      expect(session.validate("archipelago", p, { notInAreaTypes: ["land"] }).valid).toBe(true);
    }
    // merged state contains them, the editor state does not
    expect(session.state().maps[0]!.objects.length).toBe(state.maps[0]!.objects.length + 6);
    expect(computeRevision(state)).toBe(revision);
    // same seed, same positions
    const again = new TestSession(state).generate("archipelago", conditions, { count: 6, type: "waypoint" }, "abc");
    expect(again.results).toEqual(r.results);
  });

  it("reports exhausted placements and checks single positions", () => {
    const session = new TestSession(example());
    const r = session.generate(
      "archipelago",
      { inAreaTypes: ["land"], notInAreaTypes: ["land"] },
      { count: 2, maxAttempts: 20 },
    );
    expect(r.created).toEqual([]);
    expect(r.requested).toBe(2);
    expect(r.results[0]).toMatchObject({ ok: false, error: "ATLAS_PLACEMENT_EXHAUSTED" });
    const check = session.validate("archipelago", [760, 250], { inAreaTypes: ["land"], minDistance: 10 });
    expect(check.valid).toBe(false);
    expect(check.checks.find((c) => c.constraint === "inAreaTypes")?.ok).toBe(true);
    expect(check.checks.find((c) => c.constraint === "minDistanceToObjects")?.ok).toBe(false);
  });

  it("moves, hides and removes test objects; static objects only change visibility", () => {
    const session = new TestSession(example());
    const [id] = session.generate("archipelago", {}, { count: 1 }).created;
    // first point type of the example is "building"; its default layer is missing on this map
    expect(session.map("archipelago").objects.get(id!)).toMatchObject({ type: "building", layer: "places" });
    expect(session.move("archipelago", id!, { type: "Point", coordinates: [10, 10] })).toBe(true);
    expect(session.map("archipelago").objects.get(id!)?.geometry).toEqual({ type: "Point", coordinates: [10, 10] });
    expect(session.move("archipelago", "eastport", { type: "Point", coordinates: [10, 10] })).toBe(false);
    expect(session.isTestObject("archipelago", "eastport")).toBe(false);

    expect(session.toggleVisible("archipelago", "eastport")).toBe(true);
    expect(session.map("archipelago").objects.get("eastport")?.visible).toBe(false);
    expect(session.toggleVisible("archipelago", "eastport")).toBe(true);
    expect(session.map("archipelago").objects.get("eastport")?.visible).not.toBe(false);
    expect(session.toggleVisible("archipelago", "nope")).toBe(false);
    session.toggleLayer("archipelago", "places");
    expect(
      session
        .map("archipelago")
        .layers.list()
        .find((l) => l.id === "places")?.visible,
    ).toBe(false);
    session.toggleLayer("archipelago", "nope");
    expect(session.snapshot()).toContain(id!);

    expect(session.remove("archipelago", "eastport")).toBe(false);
    expect(session.remove("archipelago", id!)).toBe(true);
    expect(session.testObjects("archipelago")).toEqual([]);
    session.generate("archipelago", {}, { count: 2, layer: "areas" });
    expect(session.testObjects("archipelago").every((o) => o.layer === "areas")).toBe(true);
    session.reset();
    expect(session.testObjects("archipelago")).toEqual([]);
  });

  it("adds a test type when the project has no point type", () => {
    const state = newProject({
      id: "leer",
      name: "Leer",
      map: { id: "welt", name: "Welt", width: 100, height: 100 },
    }).state;
    const session = new TestSession(state);
    expect(session.pointTypes()).toEqual([TEST_TYPE]);
    const r = session.generate("welt", {}, { count: 3 });
    expect(r.created).toHaveLength(3);
    expect(session.testObjects("welt")[0]).toMatchObject({ type: "atlas-test", layer: "main" });
    expect(state.project.objectTypes).toBeUndefined();
  });

  it("refuses projects the runtime cannot load", () => {
    const state = example();
    const broken = {
      ...state,
      maps: [{ ...state.maps[0]!, objects: [{ ...state.maps[0]!.objects[0]!, type: "nope" }] }],
    };
    expect(() => new TestSession(broken)).toThrow(/cannot load/);
  });

  it("describes the conditions as shapes", () => {
    const session = new TestSession(example());
    const shapes = session.shapes("archipelago", {
      regions: ["east", "nope"],
      inAreaTypes: ["hazard"],
      notInAreas: ["isle-east"],
      minDistance: 30,
      minDistanceTypes: ["settlement", "path"],
    });
    expect(shapes.regions).toEqual([{ x: 500, y: 0, width: 500, height: 600 }]);
    expect(shapes.include).toHaveLength(2);
    expect(shapes.exclude).toHaveLength(1);
    expect(shapes.circles.map((c) => c.id).sort()).toEqual(["eastport", "northhaven", "southwatch"]);
    expect(shapes.circles[0]!.radius).toBe(30);
    expect(shapes.distanceFrom).toEqual(["route-north-east"]);
    expect(session.shapes("archipelago", {})).toEqual({
      regions: [],
      include: [],
      exclude: [],
      circles: [],
      distanceFrom: [],
    });
    expect(session.shapes("archipelago", { minDistance: 5 }).circles.length).toBe(4);
  });
});
