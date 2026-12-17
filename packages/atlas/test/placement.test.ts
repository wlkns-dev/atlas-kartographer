import { describe, expect, it } from "vitest";
import type { AtlasError } from "atlas-kartographer";
import { createImageTransform, isInsideImage, placementToAffine, type ImageFrame, type Vec2 } from "atlas-kartographer";
import { closeTo, testRandom } from "./helpers/random.js";

const expectVecClose = (a: Vec2, b: Vec2, tol = 1e-9) => {
  expect(closeTo(a[0], b[0], tol, tol) && closeTo(a[1], b[1], tol, tol), `${a} vs ${b}`).toBe(true);
};
const codeOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as AtlasError).code;
  }
  return undefined;
};

describe("rect placement", () => {
  const frame: ImageFrame = {
    width: 2000,
    height: 1000,
    placement: { type: "rect", bounds: { x: 500, y: -100, width: 500, height: 600 } },
  };
  const t = createImageTransform(frame);

  it("maps image corners and centre", () => {
    expect(t.imageToWorld([0, 0])).toEqual([500, -100]);
    expect(t.imageToWorld([1, 1])).toEqual([1000, 500]);
    expect(t.imageToWorld([0.5, 0.5])).toEqual([750, 200]);
    expect(t.worldBounds).toEqual({ x: 500, y: -100, width: 500, height: 600 });
  });

  it("converts pixels (non-uniform image→world scale)", () => {
    expect(t.pixelToWorld([2000, 1000])).toEqual([1000, 500]);
    expect(t.pixelToWorld([1000, 0])).toEqual([750, -100]);
    expectVecClose(t.worldToPixel([750, 200]), [1000, 500]);
  });
});

describe("Gold & Gischt style mapping", () => {
  // Game coordinates 0..100 on both axes, artwork 2400×1350 stretched onto them.
  const t = createImageTransform({
    width: 2400,
    height: 1350,
    placement: { type: "rect", bounds: { x: 0, y: 0, width: 100, height: 100 } },
  });

  it("keeps game coordinates unchanged and maps them onto the artwork", () => {
    expectVecClose(t.worldToPixel([31, 46]), [744, 621]); // Port Royal
    expectVecClose(t.pixelToWorld([744, 621]), [31, 46]);
  });

  it("allows re-aligning artwork via control points without touching world coordinates", () => {
    // New artwork where the drawn harbours sit at slightly different pixels.
    const aligned = createImageTransform({
      width: 2400,
      height: 1350,
      placement: {
        type: "controlPoints",
        points: [
          { image: [0.3, 0.45], world: [31, 46] },
          { image: [0.14, 0.25], world: [14, 24] },
          { image: [0.85, 0.37], world: [84, 38] },
          { image: [0.55, 0.88], world: [56, 86] },
        ],
      },
    });
    expect(aligned.fit).toBeDefined();
    expect(aligned.fit!.rmsError).toBeLessThan(2); // reported, not hidden
    const back = aligned.imageToWorld(aligned.worldToImage([31, 46]));
    expectVecClose(back, [31, 46], 1e-9);
  });
});

describe("affine and control point placements", () => {
  it("supports rotated/sheared artwork", () => {
    const t = createImageTransform({
      width: 100,
      height: 100,
      placement: { type: "affine", matrix: [0, 10, -10, 0, 50, 0] }, // 90° rotation, scale 10
    });
    expect(t.imageToWorld([1, 0])).toEqual([50, 10]);
    expect(t.imageToWorld([0, 1])).toEqual([40, 0]);
    expect(t.worldBounds).toEqual({ x: 40, y: 0, width: 10, height: 10 });
  });

  it("round-trips world ↔ image ↔ pixel for random placements (property)", () => {
    const rnd = testRandom(42);
    for (let i = 0; i < 300; i++) {
      const w = Math.round(rnd.range(1, 8192));
      const h = Math.round(rnd.range(1, 8192));
      const t = createImageTransform({
        width: w,
        height: h,
        placement: {
          type: "rect",
          bounds: {
            x: rnd.range(-1e6, 1e6),
            y: rnd.range(-1e6, 1e6),
            width: rnd.range(0.01, 1e5),
            height: rnd.range(0.01, 1e5),
          },
        },
      });
      const p: Vec2 = [rnd.next(), rnd.next()];
      expectVecClose(t.worldToImage(t.imageToWorld(p)), p, 1e-7);
      const px: Vec2 = [p[0] * w, p[1] * h];
      expectVecClose(t.worldToPixel(t.pixelToWorld(px)), px, 1e-7);
    }
  });

  it("reports the fit of exact control points as ~0", () => {
    const { fit } = placementToAffine({
      type: "controlPoints",
      points: [
        { image: [0, 0], world: [10, 10] },
        { image: [1, 0], world: [110, 10] },
        { image: [0, 1], world: [10, 60] },
      ],
    });
    expect(fit!.maxError).toBeLessThan(1e-9);
  });
});

describe("invalid placements", () => {
  it("rejects degenerate inputs with structured codes", () => {
    expect(codeOf(() => placementToAffine({ type: "rect", bounds: { x: 0, y: 0, width: 0, height: 10 } }))).toBe(
      "ATLAS_REGION_PLACEMENT_SINGULAR",
    );
    expect(codeOf(() => placementToAffine({ type: "affine", matrix: [1, 2, 2, 4, 0, 0] }))).toBe(
      "ATLAS_REGION_PLACEMENT_SINGULAR",
    );
    expect(codeOf(() => placementToAffine({ type: "affine", matrix: [1, 0, 0] }))).toBe("ATLAS_ARGUMENT_INVALID");
    expect(
      codeOf(() =>
        createImageTransform({
          width: 0,
          height: 10,
          placement: { type: "rect", bounds: { x: 0, y: 0, width: 1, height: 1 } },
        }),
      ),
    ).toBe("ATLAS_ARGUMENT_INVALID");
  });

  it("knows the regular image range", () => {
    expect(isInsideImage([0, 1])).toBe(true);
    expect(isInsideImage([1.01, 0.5])).toBe(false);
    expect(isInsideImage([0.5, -0.01])).toBe(false);
  });
});
