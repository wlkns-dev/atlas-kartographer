import { describe, expect, it } from "vitest";
import {
  applyAffine,
  cameraToAffine,
  clampZoom,
  constrainCamera,
  fitCamera,
  panBy,
  screenToWorld,
  visibleWorldRect,
  worldToScreen,
  zoomAt,
  type AtlasError,
  type Camera,
  type Vec2,
  type Viewport,
} from "atlas-kartographer";
import { closeTo, testRandom } from "./helpers/random.js";

const vp: Viewport = { width: 800, height: 600 };
const expectVecClose = (a: Vec2, b: Vec2, tol = 1e-9) => {
  expect(closeTo(a[0], b[0], tol, tol) && closeTo(a[1], b[1], tol, tol), `${a} vs ${b}`).toBe(true);
};

describe("world ↔ screen", () => {
  const cam: Camera = { center: [100, 50], zoom: 2 };

  it("puts the camera centre in the viewport centre", () => {
    expect(worldToScreen(cam, vp, [100, 50])).toEqual([400, 300]);
    expect(worldToScreen(cam, vp, [110, 40])).toEqual([420, 280]);
    expect(screenToWorld(cam, vp, [0, 0])).toEqual([-100, -100]);
  });

  it("matches the affine form", () => {
    expect(applyAffine(cameraToAffine(cam, vp), [110, 40])).toEqual([420, 280]);
  });

  it("round-trips for random cameras and viewports (property)", () => {
    const rnd = testRandom(3);
    for (let i = 0; i < 500; i++) {
      const c: Camera = { center: [rnd.range(-1e7, 1e7), rnd.range(-1e7, 1e7)], zoom: Math.exp(rnd.range(-12, 8)) };
      const v: Viewport = { width: rnd.range(1, 4000), height: rnd.range(1, 4000) };
      const s: Vec2 = [rnd.range(0, v.width), rnd.range(0, v.height)];
      expectVecClose(worldToScreen(c, v, screenToWorld(c, v, s)), s, 1e-6);
    }
  });

  it("reports the visible world rectangle", () => {
    expect(visibleWorldRect(cam, vp)).toEqual({ x: -100, y: -100, width: 400, height: 300 });
  });
});

describe("fitCamera", () => {
  it("fits wide and tall bounds", () => {
    const wide = fitCamera({ x: 0, y: 0, width: 10_000, height: 300 }, vp);
    expect(wide.zoom).toBe(0.08);
    expect(wide.center).toEqual([5000, 150]);
    const tall = fitCamera({ x: -10, y: -10, width: 20, height: 600 }, vp);
    expect(tall.zoom).toBe(1);
    const vis = visibleWorldRect(tall, vp);
    expect(vis.y).toBe(-10);
    expect(vis.height).toBe(600);
  });

  it("applies padding and zoom limits", () => {
    const padded = fitCamera({ x: 0, y: 0, width: 100, height: 100 }, vp, { padding: 50 });
    expect(padded.zoom).toBe(5); // (600 − 100) / 100
    expect(fitCamera({ x: 0, y: 0, width: 1, height: 1 }, vp, { maxZoom: 20 }).zoom).toBe(20);
    expect(fitCamera({ x: 0, y: 0, width: 1e9, height: 1 }, vp, { minZoom: 0.001 }).zoom).toBe(0.001);
  });

  it("handles points and lines", () => {
    expect(fitCamera({ x: 5, y: 5, width: 0, height: 0 }, vp)).toEqual({ center: [5, 5], zoom: 1 });
    expect(fitCamera({ x: 5, y: 5, width: 0, height: 0 }, vp, { pointZoom: 8 }).zoom).toBe(8);
    expect(fitCamera({ x: 0, y: 5, width: 400, height: 0 }, vp).zoom).toBe(2);
  });

  it("rejects invalid input", () => {
    expect(() => fitCamera({ x: 0, y: 0, width: 1, height: 1 }, { width: 0, height: 10 })).toThrowError(/Viewport/);
    expect(() => fitCamera({ x: NaN, y: 0, width: 1, height: 1 }, vp)).toThrowError(/finite rectangle/);
  });
});

describe("zoomAt", () => {
  it("keeps the anchor fixed on screen (property)", () => {
    const rnd = testRandom(9);
    for (let i = 0; i < 300; i++) {
      const cam: Camera = { center: [rnd.range(-1e4, 1e4), rnd.range(-1e4, 1e4)], zoom: Math.exp(rnd.range(-5, 5)) };
      const anchor: Vec2 = [rnd.range(0, vp.width), rnd.range(0, vp.height)];
      const before = screenToWorld(cam, vp, anchor);
      const next = zoomAt(cam, vp, anchor, Math.exp(rnd.range(-2, 2)), { minZoom: 0.01, maxZoom: 50 });
      expectVecClose(worldToScreen(next, vp, before), anchor, 1e-6);
      expect(next.zoom).toBeGreaterThanOrEqual(0.01);
      expect(next.zoom).toBeLessThanOrEqual(50);
    }
  });

  it("clamps zoom and validates input", () => {
    expect(zoomAt({ center: [0, 0], zoom: 10 }, vp, [0, 0], 100, { maxZoom: 20 }).zoom).toBe(20);
    expect(() => zoomAt({ center: [0, 0], zoom: 1 }, vp, [0, 0], 0)).toThrowError(/factor/);
    let code: string | undefined;
    try {
      zoomAt({ center: [0, 0], zoom: -1 }, vp, [0, 0], 2);
    } catch (e) {
      code = (e as AtlasError).code;
    }
    expect(code).toBe("ATLAS_ARGUMENT_INVALID");
    expect(() => cameraToAffine({ center: [0, NaN], zoom: 1 }, vp)).toThrowError(/Camera/);
    expect(clampZoom(5)).toBe(5);
  });
});

describe("panBy and constrainCamera", () => {
  it("drags the map with the pointer", () => {
    const cam = panBy({ center: [100, 100], zoom: 2 }, [20, -10]);
    expect(cam).toEqual({ center: [90, 105], zoom: 2 });
  });

  it("keeps the view on the bounds or centres it when the view is larger", () => {
    const bounds = { x: 0, y: 0, width: 1000, height: 600 };
    const off = constrainCamera({ center: [-500, 300], zoom: 2 }, vp, bounds);
    expect(off.center).toEqual([200, 300]); // half visible width = 200
    const zoomedOut = constrainCamera({ center: [-500, 9999], zoom: 0.1 }, vp, bounds);
    expect(zoomedOut.center).toEqual([500, 300]);
    const withMargin = constrainCamera({ center: [-500, 300], zoom: 2 }, vp, bounds, 50);
    expect(withMargin.center[0]).toBe(150);
    const invalid = { center: [1, 2] as Vec2, zoom: 1 };
    expect(constrainCamera(invalid, vp, { x: 0, y: 0, width: 0, height: 1 })).toBe(invalid);
  });
});
