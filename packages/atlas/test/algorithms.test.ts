import { describe, expect, it } from "vitest";
import {
  boundsOfGeometry,
  checkGeometry,
  classifyPointInRing,
  distanceToGeometry,
  distanceToSegment,
  geometryIntersectsCircle,
  geometryIntersectsPolygon,
  geometryIntersectsRect,
  geometryWithinPolygon,
  lineLength,
  pointInPolygon,
  polygonArea,
  rectToPolygon,
  ringCentroid,
  ringSignedArea,
  segmentsCrossProperly,
  segmentsIntersect,
  type Geometry,
  type LinearRing,
  type PolygonGeometry,
} from "atlas-kartographer";

const square = (x: number, y: number, s: number): LinearRing => [
  [x, y],
  [x + s, y],
  [x + s, y + s],
  [x, y + s],
  [x, y],
];
const poly = (...rings: LinearRing[]): PolygonGeometry => ({ type: "Polygon", coordinates: rings });
const withHole = poly(square(0, 0, 10), square(4, 4, 2));
// Concave "U": opening at the top between x=3..7, y=0..6
const uShape = poly([
  [0, 0],
  [3, 0],
  [3, 6],
  [7, 6],
  [7, 0],
  [10, 0],
  [10, 10],
  [0, 10],
  [0, 0],
]);

describe("point in polygon", () => {
  it("handles inside, outside and holes", () => {
    expect(pointInPolygon([1, 1], withHole)).toBe(true);
    expect(pointInPolygon([5, 5], withHole)).toBe(false); // in hole
    expect(pointInPolygon([11, 5], withHole)).toBe(false);
    expect(pointInPolygon([-0.001, 5], withHole)).toBe(false);
  });

  it("counts outer edges, vertices and hole edges as inside", () => {
    expect(pointInPolygon([0, 5], withHole)).toBe(true);
    expect(pointInPolygon([10, 10], withHole)).toBe(true);
    expect(pointInPolygon([4, 5], withHole)).toBe(true); // on hole edge
    expect(classifyPointInRing([0, 5], square(0, 0, 10))).toBe("boundary");
  });

  it("handles concave shapes and rays through vertices", () => {
    expect(pointInPolygon([5, 3], uShape)).toBe(false); // in the notch
    expect(pointInPolygon([5, 8], uShape)).toBe(true);
    expect(pointInPolygon([1, 6], uShape)).toBe(true); // ray passes vertex (3,6) and (7,6)
    expect(pointInPolygon([-1, 6], uShape)).toBe(false);
  });

  it("treats unclosed rings as closed and empty polygons as empty", () => {
    const open = poly([
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ]);
    expect(pointInPolygon([5, 5], open)).toBe(true);
    expect(pointInPolygon([0, 5], open)).toBe(true); // implicit closing edge
    expect(pointInPolygon([5, 5], poly())).toBe(false);
  });

  it("works with large and negative coordinates", () => {
    const big = poly(square(-1e7, -1e7, 2e7));
    expect(pointInPolygon([9_999_999, -9_999_999], big)).toBe(true);
    expect(pointInPolygon([1e7 + 1, 0], big)).toBe(false);
  });
});

describe("distances", () => {
  it("measures point–segment distance including endpoints", () => {
    expect(distanceToSegment([5, 3], [0, 0], [10, 0])).toBe(3);
    expect(distanceToSegment([-3, 4], [0, 0], [10, 0])).toBe(5);
    expect(distanceToSegment([3, 4], [0, 0], [0, 0])).toBe(5);
  });

  it("measures point–geometry distance", () => {
    expect(distanceToGeometry([3, 4], { type: "Point", coordinates: [0, 0] })).toBe(5);
    const line: Geometry = {
      type: "LineString",
      coordinates: [
        [0, 0],
        [10, 0],
        [10, 10],
      ],
    };
    expect(distanceToGeometry([12, 5], line)).toBe(2);
    expect(distanceToGeometry([5, 5], withHole)).toBe(1); // inside hole → distance to hole edge
    expect(distanceToGeometry([1, 1], withHole)).toBe(0);
    expect(distanceToGeometry([13, 14], withHole)).toBe(5);
  });

  it("checks circles against geometries", () => {
    expect(geometryIntersectsCircle(withHole, [13, 14], 5)).toBe(true);
    expect(geometryIntersectsCircle(withHole, [13, 14], 4.99)).toBe(false);
  });
});

describe("segment intersection", () => {
  it("covers crossing, touching, collinear and parallel cases", () => {
    expect(segmentsIntersect([0, 0], [10, 10], [0, 10], [10, 0])).toBe(true);
    expect(segmentsIntersect([0, 0], [10, 0], [10, 0], [20, 5])).toBe(true); // endpoint touch
    expect(segmentsIntersect([0, 0], [10, 0], [5, 0], [15, 0])).toBe(true); // collinear overlap
    expect(segmentsIntersect([0, 0], [10, 0], [11, 0], [15, 0])).toBe(false); // collinear disjoint
    expect(segmentsIntersect([0, 0], [10, 0], [0, 1], [10, 1])).toBe(false); // parallel
    expect(segmentsIntersect([0, 0], [10, 0], [5, 1], [5, 0.0001])).toBe(false);
  });

  it("distinguishes proper crossings", () => {
    expect(segmentsCrossProperly([0, 0], [10, 10], [0, 10], [10, 0])).toBe(true);
    expect(segmentsCrossProperly([0, 0], [10, 0], [10, 0], [20, 5])).toBe(false);
    expect(segmentsCrossProperly([0, 0], [10, 0], [5, 0], [15, 0])).toBe(false);
  });
});

describe("geometry vs polygon", () => {
  const area = poly(square(0, 0, 10));

  it("detects intersection for each geometry type", () => {
    expect(geometryIntersectsPolygon({ type: "Point", coordinates: [5, 5] }, area)).toBe(true);
    expect(geometryIntersectsPolygon({ type: "Point", coordinates: [15, 5] }, area)).toBe(false);
    // Line crossing the square without any vertex inside
    const crossing: Geometry = {
      type: "LineString",
      coordinates: [
        [-5, 5],
        [15, 5],
      ],
    };
    expect(geometryIntersectsPolygon(crossing, area)).toBe(true);
    // Polygon fully containing the area, no vertex inside, no edge contact
    expect(geometryIntersectsPolygon(poly(square(-10, -10, 40)), area)).toBe(true);
    // Polygon inside the hole of another polygon does not intersect it
    expect(geometryIntersectsPolygon(poly(square(4.5, 4.5, 1)), withHole)).toBe(false);
    expect(geometryIntersectsRect({ type: "Point", coordinates: [1, 1] }, { x: 0, y: 0, width: 2, height: 2 })).toBe(
      true,
    );
  });

  it("detects containment", () => {
    expect(geometryWithinPolygon(poly(square(1, 1, 2)), area)).toBe(true);
    expect(geometryWithinPolygon(poly(square(8, 8, 4)), area)).toBe(false);
    // Line with both ends inside but passing through the hole
    const throughHole: Geometry = {
      type: "LineString",
      coordinates: [
        [1, 5],
        [9, 5],
      ],
    };
    expect(geometryWithinPolygon(throughHole, withHole)).toBe(false);
    // Both ends inside the U, but the segment leaves through the notch
    const acrossNotch: Geometry = {
      type: "LineString",
      coordinates: [
        [1, 3],
        [9, 3],
      ],
    };
    expect(geometryWithinPolygon(acrossNotch, uShape)).toBe(false);
    expect(geometryWithinPolygon({ type: "Point", coordinates: [10, 10] }, area)).toBe(true);
  });

  it("converts rectangles to polygons", () => {
    expect(rectToPolygon({ x: 1, y: 2, width: 3, height: 4 }).coordinates[0]).toEqual([
      [1, 2],
      [4, 2],
      [4, 6],
      [1, 6],
      [1, 2],
    ]);
  });
});

describe("measurements", () => {
  it("computes area, length, centroid and bounds", () => {
    expect(polygonArea(withHole)).toBe(96);
    expect(polygonArea(poly())).toBe(0);
    expect(Math.abs(ringSignedArea(square(0, 0, 2)))).toBe(4);
    expect(
      lineLength([
        [0, 0],
        [3, 4],
        [3, 10],
      ]),
    ).toBe(11);
    expect(ringCentroid(square(0, 0, 10))).toEqual([5, 5]);
    expect(
      ringCentroid([
        [0, 0],
        [5, 0],
        [10, 0],
        [0, 0],
      ]),
    ).toEqual([5, 0]); // degenerate → bbox centre
    expect(boundsOfGeometry(uShape)).toEqual({ x: 0, y: 0, width: 10, height: 10 });
    expect(boundsOfGeometry({ type: "Point", coordinates: [2, 3] })).toEqual({ x: 2, y: 3, width: 0, height: 0 });
  });
});

describe("checkGeometry", () => {
  const codes = (g: Geometry) => checkGeometry(g).map((i) => `${i.severity}:${i.code}@${i.path}`);

  it("accepts valid geometries", () => {
    expect(codes(withHole)).toEqual([]);
    expect(codes({ type: "Point", coordinates: [0, 0] })).toEqual([]);
  });

  it("reports structural problems", () => {
    expect(codes({ type: "Point", coordinates: [NaN, 0] })).toEqual(["error:NON_FINITE_COORDINATE@/coordinates"]);
    expect(codes({ type: "LineString", coordinates: [[0, 0]] })).toEqual(["error:TOO_FEW_POSITIONS@/coordinates"]);
    expect(
      codes({
        type: "LineString",
        coordinates: [
          [0, 0],
          [Infinity, 1],
        ],
      }),
    ).toEqual(["error:NON_FINITE_COORDINATE@/coordinates/1"]);
    expect(codes(poly())).toEqual(["error:TOO_FEW_POSITIONS@/coordinates"]);
    expect(
      codes(
        poly([
          [0, 0],
          [1, 0],
          [0, 0],
        ]),
      ),
    ).toEqual(["error:TOO_FEW_POSITIONS@/coordinates/0"]);
    expect(
      codes(
        poly([
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ]),
      ),
    ).toEqual(["error:RING_NOT_CLOSED@/coordinates/0"]);
    expect(
      codes(
        poly([
          [0, 0],
          [1, 0],
          [2, 0],
          [0, 0],
        ]),
      ),
    ).toEqual(["error:RING_ZERO_AREA@/coordinates/0"]);
  });

  it("warns about self-intersection (bow tie)", () => {
    expect(
      codes(
        poly([
          [0, 0],
          [10, 10],
          [10, 0],
          [0, 10],
          [0, 0],
        ]),
      ),
    ).toEqual(["warning:RING_SELF_INTERSECTION@/coordinates/0"]);
  });
});

describe("edge cases", () => {
  it("detects T-junctions in every arrangement", () => {
    // Endpoint of p lies on q, and vice versa, for both endpoints.
    expect(segmentsIntersect([5, 0], [5, 5], [0, 0], [10, 0])).toBe(true); // p1 on q
    expect(segmentsIntersect([5, 5], [5, 0], [0, 0], [10, 0])).toBe(true); // p2 on q
    expect(segmentsIntersect([0, 0], [10, 0], [5, 0], [5, 5])).toBe(true); // q1 on p
    expect(segmentsIntersect([0, 0], [10, 0], [5, 5], [5, 0])).toBe(true); // q2 on p
    // Collinear but separated: orientation is 0, bounding-box test must reject.
    expect(segmentsIntersect([0, 0], [1, 0], [2, 0], [3, 0])).toBe(false);
  });

  it("rejects a line leaving a comb-shaped polygon although vertices and midpoint are inside", () => {
    // Two notches open to the bottom at x 2–3 and 7–8; the line y=1 crosses both.
    const comb = poly([
      [0, 0],
      [2, 0],
      [2, 2],
      [3, 2],
      [3, 0],
      [7, 0],
      [7, 2],
      [8, 2],
      [8, 0],
      [10, 0],
      [10, 10],
      [0, 10],
      [0, 0],
    ]);
    const line: Geometry = {
      type: "LineString",
      coordinates: [
        [1, 1],
        [9, 1],
      ],
    };
    expect(pointInPolygon([5, 1], comb)).toBe(true);
    expect(geometryWithinPolygon(line, comb)).toBe(false);
    expect(geometryIntersectsPolygon(line, comb)).toBe(true);
  });

  it("is robust against degenerate, unvalidated input", () => {
    expect(pointInPolygon([0, 0], poly([[0, 0]]))).toBe(false);
    expect(distanceToGeometry([3, 4], { type: "LineString", coordinates: [[0, 0]] })).toBe(5);
    expect(distanceToGeometry([3, 4], { type: "LineString", coordinates: [] })).toBe(Infinity);
    expect(ringCentroid([])).toEqual([0, 0]);
    const somePolygon = poly(square(0, 0, 10));
    expect(geometryIntersectsPolygon(somePolygon, poly())).toBe(false);
  });
});
