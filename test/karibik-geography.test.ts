/**
 * @module test/karibik-geography
 * @version 0.1.2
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

describe("full Caribbean geographic import", () => {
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
    expect(serializeDocument("bundle", committed)).toBe(serializeDocument("bundle", bundle));
  }, 180_000); // Full geometry validation is substantially slower with V8 coverage.
});
