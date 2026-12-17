/**
 * @module core/selftests
 * Self-tests of the core modules (ADR-0011). Reference values are fixed;
 * the random reference values were computed with an independent
 * implementation (see packages/atlas/test/random.test.ts).
 * @since 0.1.0
 */

import { fitCamera, screenToWorld, worldToScreen, zoomAt } from "./coords/camera.js";
import { createImageTransform } from "./coords/placement.js";
import { applyAffine, fitAffine, invertAffine, multiplyAffine, type Affine } from "./geometry/affine.js";
import { checkGeometry, pointInPolygon, polygonArea, ringCentroid } from "./geometry/algorithms.js";
import type { PolygonGeometry } from "./geometry/types.js";
import { serializeDocument } from "./model/serialize.js";
import { validateDocument } from "./model/validate.js";
import { createSeededRandom, fnv1a32 } from "./random.js";
import { near, runSelfTest, type SelfTestReport } from "./selftest.js";

/** First four outputs of sfc32 after seeding (independently verified). */
export const RANDOM_REFERENCE: readonly (readonly [number | string, readonly number[]])[] = [
  [0, [1363572419, 145230303, 808754475, 4216505632]],
  [42, [1264412219, 1947509147, 3919439299, 1251167922]],
  [4294967303, [3404989448, 1745631766, 2856156403, 3234381107]],
  ["atlas", [2430474054, 777707440, 3221326146, 1487493159]],
];

export function randomSelfTest(): SelfTestReport {
  return runSelfTest("random", {
    "sfc32 reference outputs": () => {
      for (const [seed, expected] of RANDOM_REFERENCE) {
        const r = createSeededRandom(seed);
        const got = expected.map(() => r.nextUint32());
        if (!near(got, expected, 0)) return `seed ${JSON.stringify(seed)}: got ${got.join(",")}`;
      }
    },
    "fnv1a32 reference": () => fnv1a32("a") === 0xe40c292c && fnv1a32("") === 0x811c9dc5,
    "state save and restore": () => {
      const r = createSeededRandom("state");
      r.next();
      const saved = r.getState();
      const a = [r.next(), r.next()];
      r.setState(saved);
      return near([r.next(), r.next()], a, 0);
    },
    "next() in [0, 1)": () => {
      const r = createSeededRandom(7);
      for (let i = 0; i < 1000; i++) {
        const x = r.next();
        if (!(x >= 0 && x < 1)) return `out of range: ${x}`;
      }
    },
  });
}

export function geometrySelfTest(): SelfTestReport {
  const square: PolygonGeometry = {
    type: "Polygon",
    coordinates: [
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
        [0, 0],
      ],
      [
        [4, 4],
        [6, 4],
        [6, 6],
        [4, 6],
        [4, 4],
      ],
    ],
  };
  return runSelfTest("geometry", {
    "affine inverse round trip": () => {
      const m: Affine = [2, 0.5, -0.3, 1.5, 10, -4];
      return near(multiplyAffine(m, invertAffine(m)), [1, 0, 0, 1, 0, 0], 1e-12);
    },
    "fitAffine recovers an exact transform": () => {
      const m: Affine = [1.5, 0.2, -0.4, 0.8, 3, 7];
      const from: [number, number][] = [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ];
      const fit = fitAffine(from.map((p) => ({ from: p, to: applyAffine(m, p) })));
      return near(fit.matrix, m, 1e-9) && fit.maxError < 1e-9;
    },
    "point in polygon with hole": () =>
      pointInPolygon([1, 1], square) && !pointInPolygon([5, 5], square) && pointInPolygon([0, 5], square),
    "area and centroid": () => polygonArea(square) === 96 && near(ringCentroid(square.coordinates[0]!), [5, 5], 1e-12),
    "checkGeometry accepts valid input": () => checkGeometry(square).length === 0,
  });
}

export function coordsSelfTest(): SelfTestReport {
  const vp = { width: 800, height: 600 };
  return runSelfTest("coords", {
    "camera world/screen round trip": () => {
      const cam = fitCamera({ x: -50, y: 20, width: 1000, height: 400 }, vp);
      const p: [number, number] = [123.25, 77.5];
      return near(screenToWorld(cam, vp, worldToScreen(cam, vp, p)), p, 1e-9);
    },
    "zoomAt keeps the anchor fixed": () => {
      const cam = { center: [500, 300] as [number, number], zoom: 1 };
      const anchor: [number, number] = [100, 50];
      const before = screenToWorld(cam, vp, anchor);
      return near(screenToWorld(zoomAt(cam, vp, anchor, 2.5), vp, anchor), before, 1e-9);
    },
    "image placement round trip": () => {
      const t = createImageTransform({
        width: 400,
        height: 200,
        placement: { type: "affine", matrix: [800, 100, -50, 400, 10, 20] },
      });
      const uv: [number, number] = [0.3, 0.7];
      return near(t.worldToImage(t.imageToWorld(uv)), uv, 1e-12);
    },
  });
}

export function modelSelfTest(): SelfTestReport {
  const map = {
    schemaVersion: 1,
    id: "selftest",
    name: "Self test",
    bounds: { x: 0, y: 0, width: 10, height: 10 },
    regions: [],
    layers: [{ id: "default", name: "Default", order: 0 }],
    objects: [],
    areas: [],
  };
  return runSelfTest("model", {
    "minimal map is valid": () => validateDocument("map", map).length === 0,
    "invalid map is rejected": () => validateDocument("map", { ...map, id: "Not An Id" }).length > 0,
    "canonical serialization is stable": () => {
      const text = serializeDocument("map", map);
      return serializeDocument("map", JSON.parse(text)) === text;
    },
  });
}
