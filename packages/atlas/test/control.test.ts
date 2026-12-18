import { describe, expect, it } from "vitest";
import type { ProjectState } from "atlas-kartographer";
import {
  buildControlImage,
  CONTROL_PALETTE,
  controlProjection,
  type ControlImageOptions,
} from "atlas-kartographer/renderer";

const ring = (x: number, y: number, w: number, h: number) => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
  [x, y],
];

/** Map 200 × 100: one island with a lagoon (hole), a reef, a road, a harbour (point). */
const state = {
  project: {
    schemaVersion: 1,
    id: "t",
    name: "T",
    maps: [{ id: "m", path: "maps/m.map.json" }],
    areaTypes: [
      { id: "land", name: "Land" },
      { id: "reef", name: "Reef" },
      { id: "unused", name: "Unused" },
    ],
    objectTypes: [
      { id: "road", name: "Road", geometry: ["LineString"] },
      { id: "port", name: "Port", geometry: ["Point"] },
      { id: "quay", name: "Quay", geometry: ["Polygon"] },
    ],
  },
  maps: [
    {
      schemaVersion: 1,
      id: "m",
      name: "M",
      bounds: { x: 0, y: 0, width: 200, height: 100 },
      regions: [{ id: "east", name: "East", bounds: { x: 100, y: 0, width: 100, height: 100 } }],
      layers: [],
      areas: [
        {
          id: "reef-1",
          type: "reef",
          name: "Reef",
          geometry: { type: "Polygon", coordinates: [ring(150, 10, 20, 20)] },
        },
        {
          id: "isle",
          type: "land",
          name: "Isle",
          visible: false,
          geometry: { type: "Polygon", coordinates: [ring(20, 20, 60, 60), ring(40, 40, 20, 20)] },
        },
      ],
      objects: [
        { id: "harbour", type: "port", name: "Harbour", geometry: { type: "Point", coordinates: [30, 30] } },
        {
          id: "road-1",
          type: "road",
          name: "Road",
          geometry: {
            type: "LineString",
            coordinates: [
              [0, 50],
              [200, 50],
            ],
          },
        },
        {
          id: "quay-1",
          type: "quay",
          name: "Quay",
          geometry: { type: "Polygon", coordinates: [ring(100, 80, 10, 10)] },
        },
      ],
    },
  ],
} as unknown as ProjectState;

const build = (o: Partial<ControlImageOptions> = {}) => buildControlImage(state, { map: "m", ...o });

describe("control images: size and projection", () => {
  it("defaults to 1024 on the long side with the section's aspect ratio", () => {
    const r = build();
    expect([r.width, r.height, r.fit]).toEqual([1024, 512, "contain"]);
    expect(r.worldBounds).toEqual({ x: 0, y: 0, width: 200, height: 100 });
    expect(r.placement).toEqual({ type: "rect", bounds: r.worldBounds });
    expect(build({ view: { region: "east" } })).toMatchObject({ width: 1024, height: 1024 });
    expect(build({ width: 300 })).toMatchObject({ width: 300, height: 150 });
    expect(build({ height: 300 })).toMatchObject({ width: 600, height: 300 });
  });

  it("fills any aspect ratio: contain letterboxes, cover crops, stretch distorts", () => {
    const contain = build({ width: 400, height: 400 });
    expect(contain.worldBounds).toEqual({ x: 0, y: -50, width: 200, height: 200 });
    const cover = build({ width: 400, height: 400, fit: "cover" });
    expect(cover.worldBounds).toEqual({ x: 50, y: 0, width: 100, height: 100 });
    const stretch = build({ width: 400, height: 400, fit: "stretch" });
    expect(stretch.worldBounds).toEqual({ x: 0, y: 0, width: 200, height: 100 });
    expect(stretch.projection.worldToPixel).toEqual([2, 0, 0, 4, 0, 0]);
    expect(stretch.projection.pixelToWorld).toEqual([0.5, 0, 0, 0.25, 0, 0]);
  });

  it("controlProjection centres the section", () => {
    const p = controlProjection({ x: 10, y: 10, width: 10, height: 10 }, { width: 30, height: 10 });
    expect(p.worldToPixel).toEqual([1, 0, 0, 1, 0, -10]);
  });
});

describe("control images: content", () => {
  it("draws areas of all used types in project order, no labels or markers", () => {
    const r = build({ width: 200, height: 100 });
    expect(r.legend).toEqual([
      { type: "land", source: "area", color: "#ffffff", count: 1 },
      { type: "reef", source: "area", color: "#ffffff", count: 1 },
    ]);
    expect(r.svg).not.toMatch(/<text|<circle|<image|<use/);
    // Hidden areas are drawn too; holes stay open (evenodd).
    expect(r.svg).toContain(
      '<path d="M20 20L80 20L80 80L20 80L20 20ZM40 40L60 40L60 60L40 60L40 40Z" fill="#ffffff" fill-rule="evenodd"/>',
    );
    expect(r.svg).toContain('shape-rendering="crispEdges"');
    expect(r.svg).toContain('<rect width="200" height="100" fill="#000000"/>');
    expect(r.background).toBe("#000000");
    expect(r.warnings).toEqual([]);
    expect(build({ width: 200, height: 100 }).svg).toBe(r.svg);
  });

  it("selects area and object types; points are left out with a warning", () => {
    const r = build({
      width: 200,
      height: 100,
      areaTypes: ["reef"],
      objectTypes: ["road", "port", "quay"],
      lineWidth: 3,
    });
    expect(r.legend.map((l) => [l.type, l.source, l.count])).toEqual([
      ["reef", "area", 1],
      ["road", "object", 1],
      ["port", "object", 0],
      ["quay", "object", 1],
    ]);
    expect(r.svg).toContain('<path d="M0 50L200 50" fill="none" stroke="#ffffff" stroke-width="3"');
    expect(r.svg).toContain('<path d="M100 80L110 80L110 90L100 90L100 80Z" fill="#ffffff"');
    expect(r.svg).not.toContain("M20 20");
    expect(r.warnings).toEqual(["1 point object(s) of type 'port' are not drawn (markers are left out)"]);
    expect(build({ areaTypes: ["unused"] }).warnings).toEqual(["no areas of type 'unused' on map 'm'"]);
  });

  it("lines are outlines with antialiasing; invert swaps the colours", () => {
    const r = build({ kind: "lines", width: 200, height: 100, invert: true });
    expect(r.svg).not.toContain("shape-rendering");
    expect(r.svg).toContain('fill="none" stroke="#000000" stroke-width="2"');
    expect(r.svg).toContain('<rect width="200" height="100" fill="#ffffff"/>');
    expect(r.svg).not.toContain('fill-rule="evenodd"');
    expect(build({ kind: "lines", antialias: false }).svg).toContain("crispEdges");
    expect(build({ antialias: true }).svg).not.toContain("crispEdges");
  });

  it("segments use one colour per type, given or from the palette", () => {
    const r = build({ kind: "segments", objectTypes: ["road"], colors: { reef: "#123456" }, background: "#808080" });
    expect(r.legend.map((l) => [l.type, l.color])).toEqual([
      ["land", CONTROL_PALETTE[0]],
      ["reef", "#123456"],
      ["road", CONTROL_PALETTE[1]],
    ]);
    expect(r.background).toBe("#808080");
    expect(r.svg).toContain('stroke="#0000ff"');
  });

  it("generates further distinct colours beyond the palette", () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ id: `t${i}`, name: `T${i}` }));
    const s = { ...state, project: { ...state.project, areaTypes: many } } as unknown as ProjectState;
    const r = buildControlImage(s, { map: "m", kind: "segments", areaTypes: many.map((t) => t.id) });
    const colors = r.legend.map((l) => l.color);
    expect(new Set(colors).size).toBe(20);
    for (const c of colors) expect(c).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe("control images: errors", () => {
  const code = (o: Partial<ControlImageOptions>) => {
    try {
      build(o);
    } catch (e) {
      return (e as { code: string }).code;
    }
    return "none";
  };
  it("rejects bad options with a clear code", () => {
    expect(code({ map: "nope" })).toBe("ATLAS_MAP_UNKNOWN");
    expect(code({ areaTypes: ["lava"] })).toBe("ATLAS_REF_UNKNOWN");
    expect(code({ objectTypes: ["ship"] })).toBe("ATLAS_REF_UNKNOWN");
    expect(code({ view: { region: "west" } })).toBe("ATLAS_REF_UNKNOWN");
    for (const bad of [
      { width: 0 },
      { height: 8193 },
      { width: 1.5 },
      { kind: "depth" as "mask" },
      { fit: "fill" as "cover" },
      { lineWidth: 0 },
      { colors: { land: "red" } },
      { background: "#fff" },
      { view: { x: 0, y: 0, width: 0, height: 10 } },
    ])
      expect(code(bad), JSON.stringify(bad)).toBe("ATLAS_ARGUMENT_INVALID");
    expect(() => buildControlImage(state, undefined as unknown as ControlImageOptions)).toThrow(/need 'map'/);
  });
});
