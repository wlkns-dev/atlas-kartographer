/**
 * @module scripts/build-karibik-geography
 * @version 0.1.1
 * Rebuild geographic Atlas project, bundle and standalone offline HTML from
 * the committed WGS84 reference. Run after npm run build; no network needed.
 * Logging: JSON lines on stdout. Self-tests run before importing.
 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createBundle, readBundle, serializeDocument } from "atlas-kartographer";
import { importGeography, selfTest } from "./lib/karibik-geography.mjs";
import { renderGeographyDemo } from "./lib/karibik-geography-demo.mjs";

export { selfTest };

const root = fileURLToPath(new URL("../", import.meta.url));
const out = root + "examples/karibik-geografisch/";
const source = root + "references/karibik-geografie-v0.1/";
export function buildGeography() {
  selfTest();
  const state = importGeography(
    JSON.parse(readFileSync(source + "karibik-land-wgs84.geojson", "utf8")),
    JSON.parse(readFileSync(source + "pruefung.json", "utf8")),
  );
  const bundle = createBundle(state);
  const roundTrip = readBundle(bundle);
  assert.equal(roundTrip.ok && roundTrip.diagnostics.length === 0, true);
  for (const dir of [out + "maps", out + "exports"]) mkdirSync(dir, { recursive: true });
  writeFileSync(out + "atlas.project.json", serializeDocument("project", state.project));
  writeFileSync(out + "maps/karibik-geografisch.map.json", serializeDocument("map", state.maps[0]));
  writeFileSync(out + "exports/karibik-geografisch.bundle.json", serializeDocument("bundle", bundle));
  const library = readFileSync(root + "packages/atlas/dist/atlas.iife.min.js", "utf8");
  writeFileSync(out + "GG-Karibik-Offline-v0.2.html", renderGeographyDemo(library, bundle));
  console.info(
    JSON.stringify({
      level: "info",
      event: "karibik-geography-built",
      landPolygons: state.maps[0].areas.length,
      output: out,
    }),
  );
  return state;
}
buildGeography();
