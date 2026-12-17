import { describe, expect, it } from "vitest";
import {
  buildSceneModel,
  buildScene,
  composeStates,
  fitTargetBounds,
  hitTest,
  keyAction,
  limitCamera,
  pinchCamera,
  wheelZoomFactor,
  zoomLimits,
  PAN_STEP,
} from "atlas-kartographer/renderer";
import { loadExample, mutable } from "./helpers/examples.js";

const VP = { width: 800, height: 480 };
const state = loadExample().state;
const map = state.maps.find((m) => m.id === "archipelago")!;
const thrown = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e as { code: string };
  }
  throw new Error("expected an exception");
};

describe("composeStates", () => {
  it("applies consumer states first, then hover, focus, selected", () => {
    expect(composeStates({ a: ["current"], b: [] }, { hover: "a", focus: "a", selected: "c" })).toEqual({
      a: ["current", "hover", "focus"],
      c: ["selected"],
    });
    expect(composeStates({}, { hover: null, focus: null, selected: null })).toEqual({});
  });

  it("feeds multiple states into the scene in order", () => {
    const m = buildSceneModel({
      state,
      map: "archipelago",
      viewport: VP,
      options: { states: { eastport: ["hover", "selected"] } },
    });
    const e = m.layers.flatMap((l) => l.items).find((i) => i.id === "eastport")!;
    expect(e.states).toEqual(["hover", "selected"]);
    expect(e.state).toBe("selected");
    const svg = buildScene({
      state,
      map: "archipelago",
      viewport: VP,
      options: { states: { eastport: ["current", "hover"] } },
    });
    expect(svg).toContain('class="atlas-object atlas-type-settlement atlas-state-current atlas-state-hover"');
    expect(svg).toContain('data-atlas-state="current hover"');
  });
});

describe("fitTargetBounds", () => {
  it("resolves map, rect, region, objects and areas", () => {
    expect(fitTargetBounds(map, "map")).toEqual(map.bounds);
    expect(fitTargetBounds(map, { x: 1, y: 2, width: 3, height: 4 })).toEqual({ x: 1, y: 2, width: 3, height: 4 });
    expect(fitTargetBounds(map, { region: "east" })).toEqual({ x: 500, y: 0, width: 500, height: 600 });
    expect(fitTargetBounds(map, { objects: ["northhaven", "eastport"] })).toEqual({
      x: 180,
      y: 140,
      width: 580,
      height: 110,
    });
    expect(fitTargetBounds(map, { areas: ["reef"] })).toEqual({ x: 380, y: 150, width: 180, height: 150 });
  });

  it("reports unknown ids and empty lists", () => {
    expect(thrown(() => fitTargetBounds(map, { region: "x" })).code).toBe("ATLAS_REF_UNKNOWN");
    expect(thrown(() => fitTargetBounds(map, { objects: ["x"] })).code).toBe("ATLAS_OBJECT_UNKNOWN");
    expect(thrown(() => fitTargetBounds(map, { areas: ["x"] })).code).toBe("ATLAS_REF_UNKNOWN");
    expect(thrown(() => fitTargetBounds(map, { objects: [] })).code).toBe("ATLAS_ARGUMENT_INVALID");
  });
});

describe("camera limits", () => {
  it("defaults to whole-map minimum and 16× maximum", () => {
    expect(zoomLimits(map, VP, {})).toEqual({ minZoom: 0.8, maxZoom: 12.8 });
    expect(zoomLimits(map, VP, { constrain: "none" })).toEqual({ minZoom: 0.2, maxZoom: 12.8 });
    expect(zoomLimits(map, VP, { minZoom: 2, maxZoom: 1 })).toEqual({ minZoom: 2, maxZoom: 2 });
  });

  it("clamps zoom and keeps the view on the map unless unconstrained", () => {
    expect(limitCamera({ center: [-100, 900], zoom: 0.1 }, VP, map, {})).toEqual({ center: [500, 300], zoom: 0.8 });
    expect(limitCamera({ center: [0, 0], zoom: 2 }, VP, map, {})).toEqual({ center: [200, 120], zoom: 2 });
    expect(limitCamera({ center: [-100, 900], zoom: 2 }, VP, map, { constrain: "none" })).toEqual({
      center: [-100, 900],
      zoom: 2,
    });
  });
});

describe("gestures", () => {
  it("wheel: up zooms in, down zooms out, symmetric, bounded, respects deltaMode", () => {
    expect(wheelZoomFactor(-300)).toBeCloseTo(2);
    expect(wheelZoomFactor(300)).toBeCloseTo(0.5);
    expect(wheelZoomFactor(-100) * wheelZoomFactor(100)).toBeCloseTo(1);
    expect(wheelZoomFactor(-1e9)).toBe(wheelZoomFactor(-500));
    expect(wheelZoomFactor(-3, 1)).toBeCloseTo(wheelZoomFactor(-48));
    expect(wheelZoomFactor(-1, 2)).toBeCloseTo(wheelZoomFactor(-400));
  });

  it("pinch: zoom follows finger distance, midpoint keeps its world point", () => {
    const cam = { center: [500, 300] as [number, number], zoom: 0.8 };
    const c = pinchCamera(
      cam,
      VP,
      [
        [300, 240],
        [500, 240],
      ],
      [
        [300, 240],
        [600, 240],
      ],
    );
    expect(c.zoom).toBeCloseTo(1.2);
    // world under old midpoint (400,240) = (500,300) is now under new midpoint (450,240)
    expect((450 - VP.width / 2) / c.zoom + c.center[0]).toBeCloseTo(500);
    expect(
      pinchCamera(
        cam,
        VP,
        [
          [1, 1],
          [1, 1],
        ],
        [
          [2, 2],
          [2, 2],
        ],
      ).zoom,
    ).toBe(0.8);
    expect(
      pinchCamera(
        cam,
        VP,
        [
          [0, 0],
          [10, 0],
        ],
        [
          [0, 0],
          [1000, 0],
        ],
        { maxZoom: 2 },
      ).zoom,
    ).toBe(2);
  });

  it("maps keys to actions", () => {
    expect(keyAction("Enter", true)).toEqual({ type: "activate" });
    expect(keyAction(" ", true)).toEqual({ type: "activate" });
    expect(keyAction("Enter", false)).toBeNull();
    expect(keyAction("Escape", false)).toEqual({ type: "clear" });
    expect(keyAction("ArrowLeft", false)).toEqual({ type: "pan", delta: [PAN_STEP, 0] });
    expect(keyAction("ArrowRight", false)).toEqual({ type: "pan", delta: [-PAN_STEP, 0] });
    expect(keyAction("ArrowUp", false)).toEqual({ type: "pan", delta: [0, PAN_STEP] });
    expect(keyAction("ArrowDown", false)).toEqual({ type: "pan", delta: [0, -PAN_STEP] });
    expect(keyAction("+", false)).toEqual({ type: "zoom", factor: 1.25 });
    expect(keyAction("=", false)).toEqual({ type: "zoom", factor: 1.25 });
    expect(keyAction("-", false)).toEqual({ type: "zoom", factor: 0.8 });
    expect(keyAction("_", false)).toEqual({ type: "zoom", factor: 0.8 });
    expect(keyAction("0", false)).toEqual({ type: "reset" });
    expect(keyAction("x", false)).toBeNull();
  });
});

describe("hitTest", () => {
  const harbor = buildSceneModel({ state, map: "harbor-town", viewport: { width: 1200, height: 360 } });
  const archi = buildSceneModel({ state, map: "archipelago", viewport: VP });

  it("finds points, lines and polygons, topmost first", () => {
    expect(hitTest(archi, [608, 200])).toBe("eastport");
    expect(hitTest(archi, [608 + 10, 200])).toBeNull();
    expect(hitTest(archi, [608 + 10, 200], 4)).toBe("eastport");
    // route segment northhaven (144,112) → (336,160), midpoint (240,136)
    expect(hitTest(archi, [240, 136])).toBe("route-north-east");
    expect(hitTest(archi, [240, 146])).toBeNull();
    expect(hitTest(harbor, [560, 220])).toBe("market");
    expect(hitTest(harbor, [700, 300])).toBeNull();
  });

  it("ignores non-interactive objects", () => {
    const s = mutable(state);
    s.maps[0].objects.find((o: { id: string }) => o.id === "eastport").interactive = false;
    // The route ends at eastport and is now the topmost interactive item there.
    expect(hitTest(buildSceneModel({ state: s, map: "archipelago", viewport: VP }), [608, 200])).toBe(
      "route-north-east",
    );
  });
});
