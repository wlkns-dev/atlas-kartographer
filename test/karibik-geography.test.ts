/**
 * @module test/karibik-geography
 * @version 0.1.3
 * Geographic import correctness: independent projection controls, full source
 * preservation and reproducible export. Self-tests of both modules included.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createBundle, readBundle, serializeDocument, distanceToGeometry } from "atlas-kartographer";
import { project, unproject, importGeography, selfTest } from "../scripts/lib/karibik-geography.mjs";
import { FICTIONAL_PLACES } from "../scripts/lib/karibik-fictional-places.mjs";
import { selfTest as demoSelfTest } from "../scripts/lib/karibik-geography-demo.mjs";
const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const source = read("../references/karibik-geografie-v0.1/karibik-land-wgs84.geojson");
const references = read("../references/karibik-geografie-v0.1/pruefung.json");

// Different V8/libm versions vary by ~1e-12 projected km. Keep structure,
// strings and all other data exact; allow at most 1e-8 km (10 micrometres).
function firstDifference(a: unknown, b: unknown, path = "$", tolerance = 1e-8): string | null {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= tolerance ? null : path;
  if (Object.is(a, b)) return null;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return path;
  const left = a as Record<string, unknown>,
    right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  if (keys.join("\0") !== Object.keys(right).join("\0")) return path;
  for (const key of keys) {
    const difference = firstDifference(left[key], right[key], path + "/" + key, tolerance);
    if (difference) return difference;
  }
  return null;
}

describe("full Caribbean geographic import", () => {
  it("tolerates engine roundoff while rejecting changed positions, names and structure", () => {
    expect(firstDifference({ x: 1291.7688117178045 }, { x: 1291.7688117178036 })).toBeNull();
    expect(firstDifference({ x: 1291 }, { x: 1291.001 })).toBe("$/x");
    expect(firstDifference({ name: "Cala Azul" }, { name: "Other" })).toBe("$/name");
    expect(firstDifference({ points: [1, 2] }, { points: [1] })).toBe("$/points");
    expect(firstDifference([1], { 0: 1 })).toBe("$");
  });
  it("matches independent EPSG:3395 controls and reverses the coordinate transform", () => {
    expect(selfTest().ok).toBe(true);
    expect(demoSelfTest().ok).toBe(true);
    const havana = project([-82.3666, 23.1136]);
    expect(havana[0]).toBeCloseTo(1962.9411089541093, 8);
    expect(havana[1]).toBeCloseTo(1243.0382745810837, 8);
    expect(() => project([NaN, 10])).toThrow(RangeError);
  });
  it("preserves every polygon, hole and vertex and exports a valid round-trip bundle", () => {
    const state = importGeography(source, references);
    const map = state.maps[0];
    expect(map.areas).toHaveLength(1061);
    expect(map.regions).toHaveLength(6);
    const byId = new Map(map.areas.map((a: { id: string }) => [a.id, a]));
    for (const feature of source.features) {
      const area = byId.get(feature.properties.id)!;
      expect(area.geometry.coordinates.length).toBe(feature.geometry.coordinates.length);
      feature.geometry.coordinates.forEach((ring: number[][], r: number) => {
        expect(area.geometry.coordinates[r].length).toBe(ring.length);
        for (const i of [0, Math.floor(ring.length / 2), ring.length - 1]) {
          const recovered = unproject(area.geometry.coordinates[r][i]);
          expect(recovered[0]).toBeCloseTo(ring[i][0], 9);
          expect(recovered[1]).toBeCloseTo(ring[i][1], 9);
        }
      });
    }
    const fictional = map.objects.filter((o: { type: string }) => o.type === "fictional-place");
    expect(fictional.map((o: { id: string }) => o.id).sort()).toEqual(["ort_cala_azul", "ort_nebelschlucht"]);
    for (const place of FICTIONAL_PLACES) {
      const object = fictional.find((o: { id: string }) => o.id === place.id)!;
      expect(object.metadata).toMatchObject({
        fictional: true,
        gameId: place.id,
        slot: place.slot,
        legacyCoordinates: place.legacyCoordinates,
      });
      const coast = byId.get(place.coast)!;
      const distance = Math.min(
        ...coast.geometry.coordinates.map((ring: [number, number][]) =>
          distanceToGeometry(object.geometry.coordinates, { type: "LineString", coordinates: ring }),
        ),
      );
      expect(distance).toBeLessThan(0.1); // Within 100 projected metres of the unchanged source coastline.
    }
    expect(map.regions.find((r: { id: string }) => r.id === "kleine-antillen")!.name).toBe("Inseln über dem Winde");
    expect(map.objects.find((o: { id: string }) => o.id === "reference-dominica")!.name).toBe("Dominica");
    const bundle = createBundle(state);
    const roundTrip = readBundle(bundle);
    expect(roundTrip.ok && roundTrip.diagnostics.length === 0).toBe(true);
    const committed = read("../examples/karibik-geografisch/exports/karibik-geografisch.bundle.json");
    expect(
      firstDifference(
        JSON.parse(serializeDocument("bundle", committed)),
        JSON.parse(serializeDocument("bundle", bundle)),
      ),
    ).toBeNull();
  }, 180_000); // Full geometry validation is substantially slower with V8 coverage.
});
