import { describe, expect, it } from "vitest";
import {
  AtlasError,
  IDENTITY,
  affineFromRect,
  affineRectToRect,
  applyAffine,
  applyAffineVector,
  determinant,
  fitAffine,
  invertAffine,
  isSingular,
  multiplyAffine,
  type Affine,
  type Vec2,
} from "atlas-kartographer";
import { closeTo, testRandom } from "./helpers/random.js";

const expectVecClose = (a: Vec2, b: Vec2, rel = 1e-9) => {
  expect(closeTo(a[0], b[0], rel, rel), `${a} vs ${b}`).toBe(true);
  expect(closeTo(a[1], b[1], rel, rel), `${a} vs ${b}`).toBe(true);
};

function randomAffine(rnd: ReturnType<typeof testRandom>): Affine {
  for (;;) {
    const m: Affine = [
      rnd.range(-5, 5),
      rnd.range(-5, 5),
      rnd.range(-5, 5),
      rnd.range(-5, 5),
      rnd.range(-1e4, 1e4),
      rnd.range(-1e4, 1e4),
    ];
    if (Math.abs(determinant(m)) > 0.5) return m;
  }
}

describe("affine basics", () => {
  it("applies translation, scale and shear in SVG order", () => {
    const m: Affine = [2, 1, 3, 4, 5, 6]; // x' = 2x + 3y + 5, y' = 1x + 4y + 6
    expect(applyAffine(m, [1, 1])).toEqual([10, 11]);
    expect(applyAffineVector(m, [1, 1])).toEqual([5, 5]);
    expect(applyAffine(IDENTITY, [7, -3])).toEqual([7, -3]);
  });

  it("composes right-to-left", () => {
    const translate: Affine = [1, 0, 0, 1, 10, 0];
    const scale2: Affine = [2, 0, 0, 2, 0, 0];
    expect(applyAffine(multiplyAffine(translate, scale2), [1, 1])).toEqual([12, 2]);
    expect(applyAffine(multiplyAffine(scale2, translate), [1, 1])).toEqual([22, 2]);
  });

  it("maps unit square and rectangles", () => {
    const m = affineFromRect({ x: -50, y: 20, width: 200, height: 100 });
    expect(applyAffine(m, [0, 0])).toEqual([-50, 20]);
    expect(applyAffine(m, [1, 1])).toEqual([150, 120]);
    const r2r = affineRectToRect({ x: 0, y: 0, width: 100, height: 100 }, { x: 10, y: 10, width: 50, height: 25 });
    expect(applyAffine(r2r, [100, 100])).toEqual([60, 35]);
  });
});

describe("inversion", () => {
  it("round-trips random points through random matrices (property)", () => {
    const rnd = testRandom(1);
    for (let i = 0; i < 500; i++) {
      const m = randomAffine(rnd);
      const inv = invertAffine(m);
      const p: Vec2 = [rnd.range(-1e5, 1e5), rnd.range(-1e5, 1e5)];
      expectVecClose(applyAffine(inv, applyAffine(m, p)), p, 1e-8);
      const composed = multiplyAffine(m, inv);
      composed.forEach((v, k) => expect(closeTo(v, IDENTITY[k]!, 1e-9, 1e-7)).toBe(true));
    }
  });

  it("detects singularity independent of scale", () => {
    expect(isSingular([1, 2, 2, 4, 0, 0])).toBe(true); // collinear columns
    expect(isSingular([0, 0, 0, 0, 1, 1])).toBe(true);
    expect(isSingular([1e-8, 0, 0, 1e-8, 0, 0])).toBe(false); // tiny but regular
    expect(isSingular([1e8, 0, 0, 1e8, 0, 0])).toBe(false);
    expect(() => invertAffine([1, 2, 2, 4, 0, 0])).toThrowError(AtlasError);
    try {
      invertAffine([1, 2, 2, 4, 0, 0]);
    } catch (e) {
      expect((e as AtlasError).code).toBe("ATLAS_REGION_PLACEMENT_SINGULAR");
    }
    expect(() => invertAffine([1, 0, 0, 1, NaN, 0])).toThrowError(/not invertible/);
  });
});

describe("fitAffine (control points)", () => {
  it("is exact for three points", () => {
    const truth: Affine = [1.5, 0.2, -0.3, 2, 100, -40];
    const from: Vec2[] = [
      [0, 0],
      [1, 0],
      [0, 1],
    ];
    const fit = fitAffine(from.map((p) => ({ from: p, to: applyAffine(truth, p) })));
    fit.matrix.forEach((v, i) => expect(closeTo(v, truth[i]!, 1e-12, 1e-10)).toBe(true));
    expect(fit.maxError).toBeLessThan(1e-9);
  });

  it("recovers the transform from many noisy points (least squares)", () => {
    const rnd = testRandom(7);
    const truth: Affine = [800, 10, -5, 600, 1200, 300];
    const points = Array.from({ length: 40 }, () => {
      const p: Vec2 = [rnd.next(), rnd.next()];
      const t = applyAffine(truth, p);
      return { from: p, to: [t[0] + rnd.range(-0.5, 0.5), t[1] + rnd.range(-0.5, 0.5)] as Vec2 };
    });
    const fit = fitAffine(points);
    expect(fit.rmsError).toBeLessThan(0.5);
    expect(fit.maxError).toBeLessThan(1);
    expectVecClose(applyAffine(fit.matrix, [0.5, 0.5]), applyAffine(truth, [0.5, 0.5]), 1e-3);
  });

  it("stays accurate far from the origin (conditioning)", () => {
    const truth: Affine = [1, 0, 0, 1, 0, 0];
    const base = 1e6;
    const pts: Vec2[] = [
      [base, base],
      [base + 1, base],
      [base, base + 1],
      [base + 1, base + 1],
    ];
    const fit = fitAffine(pts.map((p) => ({ from: p, to: applyAffine(truth, p) })));
    expect(fit.maxError).toBeLessThan(1e-6);
  });

  it("rejects too few or collinear points", () => {
    expect(() =>
      fitAffine([
        { from: [0, 0], to: [0, 0] },
        { from: [1, 0], to: [1, 0] },
      ]),
    ).toThrowError(/At least 3/);
    expect(() =>
      fitAffine([
        { from: [0, 0], to: [0, 0] },
        { from: [1, 1], to: [1, 1] },
        { from: [2, 2], to: [2, 2] },
      ]),
    ).toThrowError(/collinear/);
  });
});

describe("fitAffine numerics", () => {
  it("stays exact when the source spread is very anisotropic (needs pivoting)", () => {
    // Tiny u-range, large correlated v-range: elimination must pivot.
    const truth: Affine = [3, -1, 0.5, 2, 7, 11];
    const from: Vec2[] = [
      [0, 0],
      [0.001, 100],
      [0.002, 200],
      [0.0005, 400],
    ];
    const fit = fitAffine(from.map((p) => ({ from: p, to: applyAffine(truth, p) })));
    expect(fit.maxError).toBeLessThan(1e-6);
  });
});
