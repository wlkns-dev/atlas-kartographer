import { describe, expect, it } from "vitest";
import {
  add,
  boundsOfPoints,
  cross,
  distance,
  dot,
  isFiniteVec,
  isValidRect,
  length,
  lerp,
  rectCenter,
  rectContains,
  rectExpand,
  rectIntersection,
  rectsIntersect,
  rectUnion,
  scale,
  sub,
  vec,
  vecEquals,
} from "atlas-kartographer";

describe("vector arithmetic", () => {
  it("computes basic operations", () => {
    expect(add([1, 2], [3, 4])).toEqual([4, 6]);
    expect(sub([1, 2], [3, 5])).toEqual([-2, -3]);
    expect(scale([1, -2], 3)).toEqual([3, -6]);
    expect(dot([1, 2], [3, 4])).toBe(11);
    expect(cross([1, 0], [0, 1])).toBe(1);
    expect(length([3, 4])).toBe(5);
    expect(distance([1, 1], [4, 5])).toBe(5);
    expect(lerp([0, 0], [10, 20], 0.25)).toEqual([2.5, 5]);
    expect(vec(1, 2)).toEqual([1, 2]);
  });

  it("compares with tolerance and detects non-finite values", () => {
    expect(vecEquals([1, 1], [1 + 1e-12, 1], 1e-9)).toBe(true);
    expect(vecEquals([1, 1], [1.1, 1])).toBe(false);
    expect(isFiniteVec([1, NaN])).toBe(false);
    expect(isFiniteVec([1, Infinity])).toBe(false);
    expect(isFiniteVec([0, -5])).toBe(true);
  });
});

describe("rectangles", () => {
  const r = { x: 0, y: 0, width: 10, height: 5 };

  it("validates size and finiteness", () => {
    expect(isValidRect(r)).toBe(true);
    expect(isValidRect({ ...r, width: 0 })).toBe(false);
    expect(isValidRect({ ...r, height: -1 })).toBe(false);
    expect(isValidRect({ ...r, x: NaN })).toBe(false);
  });

  it("contains border points", () => {
    expect(rectContains(r, [10, 5])).toBe(true);
    expect(rectContains(r, [0, 0])).toBe(true);
    expect(rectContains(r, [10.0001, 5])).toBe(false);
    expect(rectCenter(r)).toEqual([5, 2.5]);
  });

  it("intersects, unites and expands", () => {
    const other = { x: 10, y: 5, width: 2, height: 2 };
    expect(rectsIntersect(r, other)).toBe(true); // touching corner
    expect(rectIntersection(r, other)).toBeNull(); // but no area
    expect(rectIntersection(r, { x: 5, y: -1, width: 10, height: 3 })).toEqual({ x: 5, y: 0, width: 5, height: 2 });
    expect(rectsIntersect(r, { x: 11, y: 0, width: 1, height: 1 })).toBe(false);
    expect(rectUnion(r, { x: -5, y: 2, width: 2, height: 10 })).toEqual({ x: -5, y: 0, width: 15, height: 12 });
    expect(rectExpand(r, 1)).toEqual({ x: -1, y: -1, width: 12, height: 7 });
  });

  it("computes bounds of points", () => {
    expect(boundsOfPoints([])).toBeNull();
    expect(boundsOfPoints([[3, 4]])).toEqual({ x: 3, y: 4, width: 0, height: 0 });
    expect(
      boundsOfPoints([
        [3, -4],
        [-1, 8],
        [2, 2],
      ]),
    ).toEqual({ x: -1, y: -4, width: 4, height: 12 });
  });
});
