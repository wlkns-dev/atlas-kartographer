import { describe, expect, it } from "vitest";
import {
  createAtlas,
  createSeededRandom,
  isAtlasError,
  type Atlas,
  type MapHandle,
  type ObjectInput,
  type PlacementConstraints,
} from "atlas-kartographer";
import { loadExample } from "./helpers/examples.js";

const load = (): Atlas => {
  const { state } = loadExample();
  const atlas = createAtlas({ random: createSeededRandom("atlas-012") });
  atlas.loadProject(state.project, state.maps);
  return atlas;
};
const arch = (): MapHandle => load().map("archipelago");
const ids = (xs: readonly { id: string }[]) => xs.map((x) => x.id);
const code = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (e) {
    return isAtlasError(e) ? e.code : `non-atlas: ${String(e)}`;
  }
  return undefined;
};
const waypoint = (id: string, at: [number, number], extra: Partial<ObjectInput> = {}): ObjectInput => ({
  id,
  type: "waypoint",
  name: `WP ${id}`,
  geometry: { type: "Point", coordinates: at },
  ...extra,
});

// archipelago: eastport [760,250] (isle-east), northhaven [180,140] (isle-north),
// southwatch [300,470] (isle-south), reef-buoy [365,310], route-north-east line.
describe("objects.query", () => {
  it("returns all merged objects sorted by id without filters", () => {
    const m = arch();
    m.objects.create(waypoint("aaa", [10, 10]));
    expect(ids(m.objects.query())).toEqual([
      "aaa",
      "eastport",
      "northhaven",
      "reef-buoy",
      "route-north-east",
      "southwatch",
    ]);
  });

  it("filters by type, layer, origin, visibility and text", () => {
    const m = arch();
    m.objects.create(waypoint("flare", [500, 500]));
    expect(ids(m.objects.query({ types: ["settlement"] }))).toEqual(["eastport", "northhaven", "southwatch"]);
    expect(ids(m.objects.query({ layers: ["paths"] }))).toEqual(["route-north-east"]);
    expect(ids(m.objects.query({ origin: "dynamic" }))).toEqual(["flare"]);
    expect(ids(m.objects.query({ origin: "static", types: ["waypoint"] }))).toEqual(["reef-buoy"]);
    m.objects.setVisible("southwatch", false);
    expect(ids(m.objects.query({ visible: false }))).toEqual(["southwatch"]);
    m.layers.setVisible("paths", false);
    expect(ids(m.objects.query({ visible: false }))).toEqual(["route-north-east", "southwatch"]);
    expect(m.objects.query({ visible: true }).length).toBe(4);
    expect(ids(m.objects.query({ text: "HAVEN", types: ["settlement"] }))).toEqual(["northhaven"]);
    expect(ids(m.objects.query({ text: "wp fl" }))).toEqual(["flare"]);
  });

  it("filters by region (field or bounds)", () => {
    const m = arch();
    expect(ids(m.objects.query({ regions: ["east"] }))).toEqual(["eastport", "route-north-east"]);
    m.objects.create(waypoint("tagged", [700, 100], { region: "west" }));
    expect(ids(m.objects.query({ regions: ["west"] }))).toContain("tagged");
    expect(ids(m.objects.query({ regions: ["east"] }))).not.toContain("tagged");
    expect(code(() => m.objects.query({ regions: ["nope"] }))).toBe("ATLAS_REF_UNKNOWN");
  });

  it("filters spatially: circle, area, area type, bbox, polygon, with modes", () => {
    const m = arch();
    const circle = { circle: { center: [300, 200] as [number, number], radius: 140 } };
    expect(ids(m.objects.query({ within: circle }))).toEqual(["northhaven", "reef-buoy", "route-north-east"]);
    expect(ids(m.objects.query({ within: circle, mode: "contains" }))).toEqual(["northhaven", "reef-buoy"]);
    expect(ids(m.objects.query({ within: { area: "isle-east" } }))).toEqual(["eastport", "route-north-east"]);
    expect(ids(m.objects.query({ within: { area: "isle-east" }, mode: "contains" }))).toEqual(["eastport"]);
    expect(ids(m.objects.query({ within: { areaType: "land" }, types: ["settlement"] }))).toEqual([
      "eastport",
      "northhaven",
      "southwatch",
    ]);
    expect(ids(m.objects.query({ within: { bbox: { x: 0, y: 0, width: 400, height: 600 } } }))).toEqual([
      "northhaven",
      "reef-buoy",
      "route-north-east",
      "southwatch",
    ]);
    expect(
      ids(m.objects.query({ within: { bbox: { x: 0, y: 0, width: 400, height: 600 } }, mode: "contains" })),
    ).toEqual(["northhaven", "reef-buoy", "southwatch"]);
    const triangle: [number, number][] = [
      [250, 400],
      [350, 400],
      [300, 520],
    ];
    expect(ids(m.objects.query({ within: { polygon: triangle } }))).toEqual(["southwatch"]);
    expect(ids(m.objects.query({ within: { polygon: [...triangle, triangle[0]!] } }))).toEqual(["southwatch"]);
  });

  it("sorts by distance and limits", () => {
    const m = arch();
    const within = { circle: { center: [360, 300] as [number, number], radius: 1000 } };
    const sorted = ids(m.objects.query({ within, sort: "distance" }));
    expect(sorted[0]).toBe("reef-buoy");
    expect(sorted).toHaveLength(5);
    expect(ids(m.objects.query({ within, sort: "distance", limit: 2 }))).toEqual(sorted.slice(0, 2));
    expect(m.objects.query({ limit: 0 })).toEqual([]);
  });

  it("rejects invalid queries", () => {
    const m = arch();
    const bad: unknown[] = [
      null,
      { types: "settlement" },
      { origin: "both" },
      { mode: "touches" },
      { sort: "name" },
      { sort: "distance" },
      { limit: -1 },
      { text: 5 },
      { within: {} },
      { within: { circle: { center: [0, 0], radius: -1 } } },
      { within: { circle: { center: [0, Number.NaN], radius: 1 } } },
      { within: { bbox: { x: 0, y: 0, width: 0, height: 1 } } },
      { within: { polygon: [[0, 0]] } },
    ];
    for (const q of bad)
      expect(
        code(() => m.objects.query(q as never)),
        JSON.stringify(q),
      ).toBe("ATLAS_ARGUMENT_INVALID");
    expect(code(() => m.objects.query({ within: { area: "nope" } }))).toBe("ATLAS_REF_UNKNOWN");
    expect(code(() => m.objects.query({ within: { areaType: "nope" } }))).toBe("ATLAS_REF_UNKNOWN");
  });
});

describe("positions.validate", () => {
  it("reports every constraint with details", () => {
    const m = arch();
    const c: PlacementConstraints = {
      inAreaTypes: ["land"],
      notInAreaTypes: ["hazard"],
      minDistanceToObjects: { distance: 30, types: ["settlement"] },
      minDistanceTo: [{ point: [0, 0], distance: 10 }],
      maxDistanceTo: [{ point: [760, 250], distance: 100 }],
    };
    const ok = m.positions.validate([800, 260], c);
    expect(ok.valid).toBe(true);
    expect(ok.checks.map((x) => x.constraint)).toEqual([
      "bounds",
      "inAreaTypes",
      "notInAreaTypes",
      "minDistanceTo",
      "maxDistanceTo",
      "minDistanceToObjects",
    ]);
    expect(ok.checks.find((x) => x.constraint === "inAreaTypes")?.detail).toBe("isle-east");
    const near = m.positions.validate([765, 250], c);
    expect(near.valid).toBe(false);
    expect(near.checks.find((x) => !x.ok)).toMatchObject({
      constraint: "minDistanceToObjects",
      detail: { id: "eastport", distance: 5 },
    });
    const storm = m.positions.validate([700, 320], { notInAreas: ["storm-belt"], inAreas: ["isle-east"] });
    expect(storm.checks).toEqual([
      { constraint: "bounds", ok: true },
      { constraint: "inAreas", ok: false },
      { constraint: "notInAreas", ok: false, detail: "storm-belt" },
    ]);
    expect(m.positions.validate([-1, 0]).valid).toBe(false);
    expect(m.positions.validate([10, 10], { regions: ["west"] }).valid).toBe(true);
    expect(m.positions.validate([600, 10], { regions: ["west"] }).valid).toBe(false);
  });

  it("passes the map handle to predicates", () => {
    const m = arch();
    const r = m.positions.validate([10, 10], { predicate: (p, map) => map.id === "archipelago" && p[0] === 10 });
    expect(r.checks.at(-1)).toEqual({ constraint: "predicate", ok: true });
    expect(m.positions.validate([10, 10], { predicate: () => "yes" as unknown as boolean }).valid).toBe(false);
  });

  it("rejects invalid constraints", () => {
    const m = arch();
    const bad: unknown[] = [
      null,
      { regions: "west" },
      { bounds: { x: 0, y: 0, width: -1, height: 1 } },
      { minDistanceTo: {} },
      { minDistanceTo: [{ point: [0, 0], distance: -1 }] },
      { maxDistanceTo: [{ point: [0], distance: 1 }] },
      { minDistanceToObjects: { distance: Number.POSITIVE_INFINITY } },
      { minDistanceToObjects: { distance: 1, origin: "x" } },
      { predicate: 1 },
    ];
    for (const c of bad)
      expect(
        code(() => m.positions.validate([1, 1], c as never)),
        JSON.stringify(c),
      ).toBe("ATLAS_ARGUMENT_INVALID");
    expect(code(() => m.positions.validate([1] as never))).toBe("ATLAS_ARGUMENT_INVALID");
    expect(code(() => m.positions.validate([1, 1], { inAreas: ["nope"] }))).toBe("ATLAS_REF_UNKNOWN");
    expect(code(() => m.positions.validate([1, 1], { regions: ["nope"] }))).toBe("ATLAS_REF_UNKNOWN");
  });
});

const HARBOUR_SPOTS: PlacementConstraints = {
  inAreaTypes: ["land"],
  notInAreaTypes: ["hazard"],
  minDistanceToObjects: { distance: 25, types: ["settlement", "path"] },
};

describe("positions.random / randomMany", () => {
  it("is deterministic and every position satisfies the constraints", () => {
    const a = arch().positions.randomMany(8, HARBOUR_SPOTS);
    const b = arch().positions.randomMany(8, HARBOUR_SPOTS);
    expect(a).toEqual(b);
    const m = arch();
    for (const r of a) {
      expect(r.ok).toBe(true);
      if (r.ok) expect(m.positions.validate(r.position, HARBOUR_SPOTS).valid).toBe(true);
    }
    const pts = a.flatMap((r) => (r.ok ? [r.position] : []));
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        expect(Math.hypot(pts[i]![0] - pts[j]![0], pts[i]![1] - pts[j]![1])).toBeGreaterThanOrEqual(25);
      }
    }
  });

  it("matches the golden placement file", async () => {
    const m = arch();
    const golden = {
      seed: "atlas-012",
      single: m.positions.random({ inAreas: ["isle-south"] }),
      near: m.positions.random({ maxDistanceTo: [{ point: [180, 140], distance: 120 }], notInAreaTypes: ["land"] }),
      many: m.positions.randomMany(5, HARBOUR_SPOTS, { random: createSeededRandom(7) }),
    };
    await expect(JSON.stringify(golden, null, 2) + "\n").toMatchFileSnapshot("./__golden__/placement.json");
  });

  it("uses exactly two draws per candidate", () => {
    let draws = 0;
    const counting = { next: () => (draws++, 0.5) };
    const r = arch().positions.random(
      { minDistanceTo: [{ point: [500, 300], distance: 1 }] },
      { random: counting, maxAttempts: 3 },
    );
    expect(r).toEqual({ ok: false, error: "ATLAS_PLACEMENT_EXHAUSTED", attempts: 3, rejectedBy: { minDistanceTo: 3 } });
    expect(draws).toBe(6);
  });

  it("uses the atlas random source by default and advances it", () => {
    const m = arch();
    const first = m.positions.random();
    const second = m.positions.random();
    expect(first).not.toEqual(second);
    expect(first).toMatchObject({ ok: true, attempts: 1 });
  });

  it("reports exhaustion with rejection counts", () => {
    const m = arch();
    const r = m.positions.random({ inAreas: ["reef"], notInAreaTypes: ["hazard"] }, { maxAttempts: 50 });
    expect(r).toEqual({
      ok: false,
      error: "ATLAS_PLACEMENT_EXHAUSTED",
      attempts: 50,
      rejectedBy: { notInAreaTypes: 50 },
    });
    expect(m.positions.random({ bounds: { x: 2000, y: 0, width: 10, height: 10 } })).toEqual({
      ok: false,
      error: "ATLAS_PLACEMENT_EXHAUSTED",
      attempts: 0,
      rejectedBy: { samplingArea: 1 },
    });
    expect(m.positions.random({ inAreas: ["isle-north"], inAreaTypes: ["hazard"] }).ok).toBe(false);
  });

  it("stops randomMany at the first exhausted position", () => {
    const m = arch();
    const r = m.positions.randomMany(10, { inAreas: ["isle-north"] }, { minSpacing: 120, maxAttempts: 200 });
    expect(r.length).toBeLessThan(10);
    expect(r.at(-1)?.ok).toBe(false);
    expect(r.slice(0, -1).every((x) => x.ok)).toBe(true);
    expect(m.positions.randomMany(0, {})).toEqual([]);
  });

  it("rejects invalid placement arguments", () => {
    const m = arch();
    expect(code(() => m.positions.random({}, { maxAttempts: 0 }))).toBe("ATLAS_ARGUMENT_INVALID");
    expect(code(() => m.positions.randomMany(1.5, {}))).toBe("ATLAS_ARGUMENT_INVALID");
    expect(code(() => m.positions.randomMany(1, {}, { minSpacing: -1 }))).toBe("ATLAS_ARGUMENT_INVALID");
  });

  it("filters objects for minDistanceToObjects by origin", () => {
    const m = arch();
    m.objects.create(waypoint("camp", [100, 500]));
    const c = (origin: "static" | "dynamic") => ({ minDistanceToObjects: { distance: 20, origin } });
    expect(m.positions.validate([105, 500], c("dynamic")).valid).toBe(false);
    expect(m.positions.validate([105, 500], c("static")).valid).toBe(true);
  });
});
