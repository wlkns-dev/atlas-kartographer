import { XMLValidator } from "fast-xml-parser";
import { describe, expect, it } from "vitest";
import type { Camera, ProjectState } from "atlas-kartographer";
import {
  buildScene,
  buildSceneModel,
  createTheme,
  escapeXml,
  type SceneInput,
  type SceneItem,
  type SceneModel,
} from "atlas-kartographer/renderer";
import { loadExample, mutable } from "./helpers/examples.js";

const VP = { width: 1000, height: 600 };
const deepFreeze = <T>(v: T): T => {
  if (v && typeof v === "object") {
    Object.freeze(v);
    for (const x of Object.values(v)) deepFreeze(x);
  }
  return v;
};
const example = (): ProjectState => loadExample().state;
const scene = (over: Partial<SceneInput> = {}) =>
  buildScene({ state: example(), map: "archipelago", viewport: VP, ...over });
const model = (over: Partial<SceneInput> = {}) =>
  buildSceneModel({ state: example(), map: "archipelago", viewport: VP, ...over });
const items = (m: SceneModel): SceneItem[] => m.layers.flatMap((l) => l.items);
const obj = (m: SceneModel, id: string) => items(m).find((i) => i.id === id);
const groupOf = (svg: string, id: string) => new RegExp(`<g id="atlas-o-${id}"[^>]*>(.*?)</g>`).exec(svg)?.[1];
const thrown = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e as { code: string };
  }
  throw new Error("expected an exception");
};

describe("buildScene output", () => {
  it("is well-formed SVG and matches the golden files", async () => {
    const a = scene({ options: { grid: 100 } });
    const b = buildScene({
      state: example(),
      map: "harbor-town",
      viewport: { width: 900, height: 400 },
      options: { showIds: true, states: { tavern: "hover" } },
    });
    for (const svg of [a, b]) expect(XMLValidator.validate(svg)).toBe(true);
    await expect(a).toMatchFileSnapshot("./__golden__/archipelago.svg");
    await expect(b).toMatchFileSnapshot("./__golden__/harbor-town.svg");
  });

  it("is deterministic and does not modify its input", () => {
    const state = deepFreeze(example());
    const input: SceneInput = { state, map: "archipelago", viewport: VP, options: { grid: 50, showIds: true } };
    expect(buildScene(input)).toBe(buildScene(input));
  });

  it("uses only presentation attributes, no CSS rules", () => {
    const svg = scene({ options: { showIds: true, grid: 100 } });
    expect(svg).not.toMatch(/<style|style="/);
  });

  it("describes the map for assistive technology and marks interactive objects", () => {
    const svg = scene();
    expect(svg).toMatch(/^<svg [^>]*role="img"[^>]*aria-label="Archipelago"/);
    expect(groupOf(svg, "eastport")).toBeDefined();
    expect(svg).toMatch(/<g id="atlas-o-eastport"[^>]*role="button"[^>]*aria-label="Eastport"/);
    const s = mutable(example());
    s.maps[0].objects.find((o: { id: string }) => o.id === "eastport").interactive = false;
    expect(buildScene({ state: s, map: "archipelago", viewport: VP })).not.toMatch(
      /<g id="atlas-o-eastport"[^>]*role="button"/,
    );
  });

  it("escapes text and attribute values", () => {
    const s = mutable(example());
    s.maps[0].name = `A <b> & "c"`;
    s.maps[0].objects.find((o: { id: string }) => o.id === "eastport").name = "<script>&";
    const svg = buildScene({ state: s, map: "archipelago", viewport: VP });
    expect(XMLValidator.validate(svg)).toBe(true);
    expect(svg).toContain('aria-label="A &lt;b&gt; &amp; &quot;c&quot;"');
    expect(svg).toContain(">&lt;script&gt;&amp;</text>");
    expect(escapeXml(`'`)).toBe("&apos;");
  });

  it("respects the id prefix", () => {
    expect(scene({ options: { idPrefix: "left" } })).toContain('id="left-o-eastport"');
  });

  it("throws for an unknown map", () => {
    expect(thrown(() => scene({ map: "nope" })).code).toBe("ATLAS_MAP_UNKNOWN");
  });
});

describe("camera and culling", () => {
  it("fits the map by default and uses a given camera", () => {
    expect(model().camera).toEqual({ center: [500, 300], zoom: 1 });
    const cam: Camera = { center: [180, 140], zoom: 4 };
    const m = model({ camera: cam });
    expect(obj(m, "northhaven")?.shape).toEqual({ type: "Point", at: [500, 300] });
    expect(scene({ camera: cam })).toContain('data-atlas-camera="180 140 4"');
  });

  it("culls items outside the viewport unless disabled", () => {
    const cam: Camera = { center: [180, 140], zoom: 4 };
    expect(obj(model({ camera: cam }), "eastport")).toBeUndefined();
    expect(obj(model({ camera: cam, options: { cull: false } }), "eastport")).toBeDefined();
    // The route crosses the view, so it is kept although both ends are far away.
    expect(obj(model({ camera: { center: [420, 200], zoom: 8 } }), "route-north-east")).toBeDefined();
  });
});

describe("layers and visibility", () => {
  it("draws layers in order and polygons before lines before points", () => {
    const m = model();
    expect(m.layers.map((l) => l.id)).toEqual(["paths", "places"]);
    expect(m.layers[1]!.items.map((i) => i.id)).toEqual(["eastport", "northhaven", "reef-buoy", "southwatch"]);
    const s = mutable(example());
    s.maps[0].objects.push({
      id: "pond",
      type: "building",
      name: "Pond",
      layer: "places",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [10, 10],
            [20, 10],
            [20, 20],
            [10, 10],
          ],
        ],
      },
    });
    s.project.objectTypes.find((t: { id: string }) => t.id === "building").defaultLayer = "places";
    const places = buildSceneModel({ state: s, map: "archipelago", viewport: VP }).layers.find(
      (l) => l.id === "places",
    )!;
    expect(places.items[0]!.id).toBe("pond");
  });

  it("hides invisible layers, objects and areas; options.layers overrides", () => {
    const s = mutable(example());
    s.maps[0].layers.find((l: { id: string }) => l.id === "paths").visible = false;
    s.maps[0].objects.find((o: { id: string }) => o.id === "southwatch").visible = false;
    s.maps[0].areas.find((a: { id: string }) => a.id === "reef").visible = false;
    const m = buildSceneModel({ state: s, map: "archipelago", viewport: VP });
    expect(m.layers.map((l) => l.id)).toEqual(["places"]);
    expect(obj(m, "southwatch")).toBeUndefined();
    expect(m.areas.map((a) => a.id)).not.toContain("reef");
    const only = buildSceneModel({ state: s, map: "archipelago", viewport: VP, options: { layers: ["paths"] } });
    expect(only.layers.map((l) => l.id)).toEqual(["paths"]);
  });

  it("puts objects without a resolvable layer below all layers", () => {
    const s = mutable(example());
    s.project.objectTypes.find((t: { id: string }) => t.id === "settlement").defaultLayer = undefined;
    const m = buildSceneModel({ state: s, map: "archipelago", viewport: VP });
    expect(m.layers[0]!.id).toBe("");
    expect(buildScene({ state: s, map: "archipelago", viewport: VP })).toContain('<g class="atlas-layer">');
  });

  it("can switch off areas and backgrounds", () => {
    const m = model({ options: { showAreas: false, showBackgrounds: false } });
    expect(m.areas).toEqual([]);
    expect(m.regions).toEqual([]);
    expect(scene({ options: { showAreas: false, showBackgrounds: false } })).not.toMatch(/atlas-areas|atlas-regions/);
  });
});

describe("styles", () => {
  it("resolves theme ← type style ← object style ← states", () => {
    const m = model();
    const north = obj(m, "northhaven")!;
    expect(north.style.marker).toMatchObject({ shape: "circle", size: 14, fill: "#2b4c7e" });
    const s = mutable(example());
    s.maps[0].objects.find((o: { id: string }) => o.id === "northhaven").style = {
      marker: { fill: "#ff0000" },
      states: { current: { marker: { stroke: "#00ff00" } } },
    };
    s.maps[0].objects.find((o: { id: string }) => o.id === "northhaven").state = "current";
    const n2 = obj(buildSceneModel({ state: s, map: "archipelago", viewport: VP }), "northhaven")!;
    // type state overlay (size 18, fill #e0a526) comes before the object's own state overlay
    expect(n2.style.marker).toMatchObject({ size: 18, fill: "#e0a526", stroke: "#00ff00" });
    expect(n2.state).toBe("current");
  });

  it("options.states wins over the stored state", () => {
    const s = mutable(example());
    s.maps[0].objects.find((o: { id: string }) => o.id === "eastport").state = "current";
    const m = buildSceneModel({
      state: s,
      map: "archipelago",
      viewport: VP,
      options: { states: { eastport: "selected" } },
    });
    expect(obj(m, "eastport")!.state).toBe("selected");
    expect(obj(m, "eastport")!.style.marker.stroke).toBe("#e0a526");
  });

  it("shows hover labels only in hover-like states; label null hides; label text overrides", () => {
    expect(obj(model(), "reef-buoy")!.label).toBeUndefined();
    for (const st of ["hover", "focus", "selected"]) {
      expect(obj(model({ options: { states: { "reef-buoy": st } } }), "reef-buoy")!.label?.text).toBe("Reef Buoy");
    }
    expect(obj(model({ options: { states: { "reef-buoy": "current" } } }), "reef-buoy")!.label).toBeUndefined();
    const s = mutable(example());
    s.maps[0].objects.find((o: { id: string }) => o.id === "eastport").label = null;
    s.maps[0].objects.find((o: { id: string }) => o.id === "northhaven").label = "N";
    const m = buildSceneModel({ state: s, map: "archipelago", viewport: VP });
    expect(obj(m, "eastport")!.label).toBeUndefined();
    expect(obj(m, "northhaven")!.label!.text).toBe("N");
  });

  it("places labels above points and at the middle of lines and polygons", () => {
    const m = model({ options: { states: { "route-north-east": "hover" } } });
    expect(obj(m, "northhaven")!.label!.at).toEqual([180, 140 - 7 - 4]);
    const route = obj(m, "route-north-east")!;
    expect(route.label!.at[0]).toBeGreaterThan(400);
    const town = buildSceneModel({
      state: example(),
      map: "harbor-town",
      viewport: { width: 1200, height: 360 },
      options: { states: { market: "hover" } },
    });
    expect(obj(town, "market")!.label!.at).toEqual([560, 220 + 12 * 0.35]);
  });

  it("draws every marker shape", () => {
    const s = mutable(example());
    const shapes = ["square", "diamond", "pin", "circle", "icon"];
    s.project.styles.settlement.marker.shape = undefined;
    s.maps[0].objects = shapes.map((shape, i) => ({
      id: `m-${shape}`,
      type: "settlement",
      name: shape,
      geometry: { type: "Point", coordinates: [100 + i * 100, 100] },
      style: { marker: { shape, opacity: 0.5 } },
    }));
    const svg = buildScene({ state: s, map: "archipelago", viewport: VP });
    expect(XMLValidator.validate(svg)).toBe(true);
    expect(groupOf(svg, "m-square")).toMatch(/^<rect /);
    expect(groupOf(svg, "m-diamond")).toMatch(/^<path d="M200 93 L207 100/);
    expect(groupOf(svg, "m-pin")).toMatch(/^<path d="M300 100 .* A7 7 0 1 1/);
    expect(groupOf(svg, "m-circle")).toMatch(/^<circle [^>]*opacity="0.5"/);
    expect(groupOf(svg, "m-icon")).toMatch(/^<circle /); // shape icon without icon → circle
  });

  it("resolves icon hrefs and falls back to a circle for missing icons", () => {
    const withIcon = scene({ options: { assets: (p) => `https://cdn.example/${p}` } });
    expect(groupOf(withIcon, "reef-buoy")).toContain('<image href="https://cdn.example/assets/icons/waypoint.png"');
    const missing = scene({ options: { assets: (p) => (p.endsWith(".png") ? undefined : p) } });
    expect(groupOf(missing, "reef-buoy")).toMatch(/^<circle /);
    const s = mutable(example());
    s.project.styles.settlement.marker.icon = "assets/x.png";
    const square = buildSceneModel({
      state: s,
      map: "archipelago",
      viewport: VP,
      options: { assets: () => undefined },
    });
    expect(obj(square, "northhaven")!.style.marker).not.toHaveProperty("icon");
    expect(obj(square, "northhaven")!.style.marker.shape).toBe("circle");
  });

  it("applies dash, opacity and theme overrides", () => {
    const svg = scene({ theme: createTheme({ background: "#000000", area: { fill: { opacity: 0.5 } } }) });
    expect(svg).toContain('<rect class="atlas-background" width="1000" height="600" fill="#000000"/>');
    expect(svg).toContain('stroke-dasharray="6 4"');
    const s = mutable(example());
    s.project.styles.path.line.opacity = 0.4;
    expect(buildScene({ state: s, map: "archipelago", viewport: VP })).toContain('stroke-opacity="0.4"');
  });
});

describe("backgrounds", () => {
  it("maps image pixels to the screen through placement and camera", () => {
    const m = model({ camera: { center: [500, 300], zoom: 0.5 } });
    const east = m.regions.find((r) => r.id === "east")!.background!;
    const west = m.regions.find((r) => r.id === "west")!.background!;
    // world = 500 + px, screen = (world - 500) * 0.5 + 500
    expect(east.status === "ok" && east.transform).toEqual([0.5, 0, 0, 0.5, 500, 150]);
    expect(west.status === "ok" && west.transform).toEqual([0.5, 0, 0, 0.5, 250, 150]);
    expect(scene({ camera: { center: [500, 300], zoom: 0.5 } })).toContain(
      '<image href="assets/archipelago-east.svg" width="500" height="600" transform="matrix(0.5 0 0 0.5 500 150)" preserveAspectRatio="none"/>',
    );
  });

  it("draws a placeholder for missing assets and invalid placements", () => {
    const svg = scene({ options: { assets: (p) => (p.includes("east") ? undefined : p) } });
    expect(svg).toContain('data-atlas-missing="assets/archipelago-east.svg"');
    expect(svg).toContain("Missing asset: assets/archipelago-east.svg");
    const s = mutable(example());
    s.maps[0].regions.find((r: { id: string }) => r.id === "east").background.placement = {
      type: "affine",
      matrix: [0, 0, 0, 0, 1, 1],
    };
    s.maps[0].regions.find((r: { id: string }) => r.id === "west").background.opacity = 0.5;
    const invalid = buildScene({ state: s, map: "archipelago", viewport: VP });
    expect(invalid).toContain("Invalid placement: assets/archipelago-east.svg");
    expect(invalid).toMatch(/<image href="assets\/archipelago-west.svg"[^>]*opacity="0.5"/);
  });

  it("renders regions without background as empty groups", () => {
    const s = mutable(example());
    delete s.maps[0].regions[0].background;
    expect(buildScene({ state: s, map: "archipelago", viewport: VP })).toContain(
      '<g id="atlas-r-east" class="atlas-region" data-atlas-kind="region" data-atlas-id="east"></g>',
    );
  });
});

describe("grid, ids and diagnostics", () => {
  it("draws grid lines over the visible part of the map", () => {
    expect(model({ options: { grid: 100 } }).grid).toHaveLength(11 + 7);
    expect(model({ camera: { center: [500, 300], zoom: 4 }, options: { grid: 100 } }).grid).toHaveLength(3 + 1);
    expect(model({ options: { grid: 1 } }).grid).toEqual([]); // too dense
    expect(model({ camera: { center: [5000, 5000], zoom: 1 }, options: { grid: 100 } }).grid).toEqual([]);
    for (const g of [0, -1, Number.NaN])
      expect(thrown(() => model({ options: { grid: g } })).code).toBe("ATLAS_ARGUMENT_INVALID");
  });

  it("prints ids in debug mode", () => {
    const svg = scene({ options: { showIds: true } });
    expect(svg).toContain('<g class="atlas-debug">');
    expect(svg).toMatch(/>storm-belt<\/text>/);
  });

  it("outlines items with diagnostics; errors win over warnings; other maps are ignored", () => {
    const d = (severity: "error" | "warning" | "info", id: string, map = "archipelago") => ({
      severity,
      code: "X",
      message: "m",
      path: "",
      map,
      id,
    });
    const m = model({
      options: {
        diagnostics: [
          d("warning", "eastport"),
          d("error", "eastport"),
          d("warning", "reef"),
          d("error", "route-north-east"),
          d("info", "northhaven"),
          d("error", "southwatch", "harbor-town"),
          { severity: "error", code: "X", message: "no id", path: "" },
        ],
      },
    });
    expect(obj(m, "eastport")!.diagnostic).toBe("error");
    expect(m.areas.find((a) => a.id === "reef")!.diagnostic).toBe("warning");
    expect(obj(m, "northhaven")!.diagnostic).toBeUndefined();
    expect(obj(m, "southwatch")!.diagnostic).toBeUndefined();
    const svg = scene({
      options: { diagnostics: [d("error", "eastport"), d("warning", "reef"), d("error", "route-north-east")] },
    });
    expect(svg).toContain('class="atlas-diagnostic atlas-diagnostic-error" data-atlas-id="eastport"');
    expect(svg).toContain('class="atlas-diagnostic atlas-diagnostic-warning" data-atlas-id="reef"');
  });
});
