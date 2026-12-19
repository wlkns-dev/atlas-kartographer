/**
 * @module scripts/lib/karibik-fictional-places
 * @version 0.1.0
 * Two fictional settlements from Gold & Gischt, placed in regions approved
 * by the project owner. Exact coastal positions are illustrative game choices,
 * not historical/geographic claims. No changes to the natural coastline.
 * Self-test: selfTest(). Source game IDs and legacy coordinates retained.
 */
import assert from "node:assert/strict";
export const GAME_SOURCE =
  "https://github.com/wlkns-dev/gold-gischt/blob/acff4a3e9e58b61c87c4fd1b71a9673920cd17fd/daten/welt18.json";
export const FICTIONAL_PLACES = [
  {
    id: "ort_cala_azul",
    name: "Cala Azul",
    lonlat: [-81.20470130099994, 22.060288804000038],
    coast: "land-00005",
    location: "Kubas Südküste",
    kind: "Fischerdorf",
    population: 350,
    description: "Fischer flicken Netze unter einer knorrigen Palme.",
    legacyCoordinates: [13, 43],
    slot: 10,
  },
  {
    id: "ort_nebelschlucht",
    name: "Nebelschlucht",
    lonlat: [-61.46834305396638, 15.562246411674302],
    coast: "land-00298",
    location: "Dominica · Inseln über dem Winde",
    kind: "Versteckte Bucht",
    population: 120,
    description: "Der Nebel gibt den Blick auf einen einzigen schiefen Steg frei.",
    legacyCoordinates: [87, 57],
    slot: 11,
  },
];
export function selfTest() {
  assert.equal(new Set(FICTIONAL_PLACES.map((p) => p.id)).size, 2);
  assert.ok(
    FICTIONAL_PLACES.every((p) => p.lonlat.length === 2 && p.lonlat.every(Number.isFinite) && p.population > 0),
  );
  return { ok: true, checks: 2 };
}
