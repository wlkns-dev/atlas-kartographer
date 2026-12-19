/**
 * @module scripts/lib/karibik-geography
 * @version 0.1.2
 * Geographic reference importer for the full Caribbean; uses public Atlas
 * operations only. No game rules. WGS84 source coordinates remain metadata.
 * EPSG:3395 coordinates are translated to kilometres with y pointing down.
 * Self-test: selfTest(), including independent PROJ control values.
 */
import assert from "node:assert/strict";
import { applyOperations } from "atlas-kartographer";
import { FICTIONAL_PLACES, GAME_SOURCE, selfTest as fictionalSelfTest } from "./karibik-fictional-places.mjs";

export const MAP_ID = "karibik-geografisch";
export const GEO_BOUNDS = [-100, 5, -55, 33];
const A = 6378137;
const E = Math.sqrt(0.0066943799901413165);
const rad = Math.PI / 180;
function northing(lat) {
  const phi = lat * rad;
  const s = E * Math.sin(phi);
  return A * Math.log(Math.tan(Math.PI / 4 + phi / 2) * ((1 - s) / (1 + s)) ** (E / 2));
}
const TOP = northing(GEO_BOUNDS[3]);
/** WGS84 [longitude, latitude] -> local kilometres, north at top. */
export function project([lon, lat]) {
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lat) >= 90) {
    throw new RangeError("Invalid WGS84 coordinates");
  }
  return [(A * (lon - GEO_BOUNDS[0]) * rad) / 1000, (TOP - northing(lat)) / 1000];
}
/** Local kilometres -> WGS84 [longitude, latitude]. Not a distance metric. */
export function unproject([x, y]) {
  const t = Math.exp(-(TOP - y * 1000) / A);
  let phi = Math.PI / 2 - 2 * Math.atan(t);
  for (let i = 0; i < 12; i++) {
    const s = E * Math.sin(phi);
    phi = Math.PI / 2 - 2 * Math.atan(t * ((1 - s) / (1 + s)) ** (E / 2));
  }
  return [GEO_BOUNDS[0] + (x * 1000) / (A * rad), phi / rad];
}
export function geographicRect([west, south, east, north]) {
  const [x, y] = project([west, north]);
  const [right, bottom] = project([east, south]);
  return { x, y, width: right - x, height: bottom - y };
}
export const REGIONS = [
  ["golf", "Golf von Mexiko & Florida", [-100, 18, -80, 33]],
  ["bahamas", "Bahamas, Turks & Caicos", [-81, 20, -69, 28]],
  ["grosse-antillen", "Große Antillen", [-86, 16, -64, 24]],
  ["kleine-antillen", "Inseln über dem Winde", [-66, 9, -58, 20]],
  ["mittelamerika", "Karibikküste Mittelamerikas", [-90, 7, -76, 22]],
  ["suedamerika", "Nordküste Südamerikas & ABC-Inseln", [-78, 5, -55, 14]],
].map(([id, name, bounds]) => ({ id, name, bounds: geographicRect(bounds) }));

export function selfTest() {
  fictionalSelfTest();
  // Control value from pyproj / EPSG:3395: Havana (-82.3666, 23.1136).
  const xy = project([-82.3666, 23.1136]);
  assert.ok(Math.abs(xy[0] - 1962.9411089541093) < 0.000001);
  assert.ok(Math.abs(xy[1] - 1243.0382745810837) < 0.000001);
  for (const point of [
    [-100, 33],
    [-55, 5],
    [-82.3666, 23.1136],
    [-59.56, 13.16],
  ]) {
    const recovered = unproject(project(point));
    point.forEach((v, i) => assert.ok(Math.abs(v - recovered[i]) < 1e-10));
  }
  assert.deepEqual(project([-100, 33]), [0, 0]);
  assert.throws(() => project([0, 90]), RangeError);
  return { ok: true, checks: 6 };
}

/** Import without simplification: retain all source polygon rings and vertices. */
export function importGeography(geojson, references) {
  selfTest();
  assert.equal(geojson.type, "FeatureCollection");
  const initial = {
    project: { schemaVersion: 1, id: MAP_ID, name: "Gold & Gischt – gesamte Karibik", maps: [] },
    maps: [],
  };
  const operations = [
    {
      op: "objectType.upsert",
      value: {
        id: "fictional-place",
        name: "Fiktiver Spielort",
        geometry: ["Point"],
        defaultLayer: "fictional",
        style: {
          marker: { shape: "diamond", size: 12, fill: "#d8a9ed", stroke: "#253442", strokeWidth: 2 },
          label: { show: "always", size: 13, color: "#f6dfef", halo: "#172f3d", offset: [0, -16] },
          states: { selected: { marker: { size: 17, fill: "#ffffff", stroke: "#b36d28", strokeWidth: 3 } } },
        },
      },
    },
    {
      op: "project.update",
      set: {
        metadata: {
          geographicCRS: "EPSG:4326",
          displayCRS: "EPSG:3395",
          sourceBounds: GEO_BOUNDS,
          projectionOrigin: [-100, 33],
          units: "projected-km-y-down",
          source: "Natural Earth Land + Minor Islands",
          distances: "Use geodesic WGS84 distances, not projected lengths.",
        },
      },
    },
    {
      op: "areaType.upsert",
      value: {
        id: "land",
        name: "Land",
        style: {
          fill: { color: "#d8c8a4", opacity: 1 },
          line: { stroke: "#fff0cf", width: 0.5 },
          label: { show: "never" },
        },
      },
    },
    {
      op: "objectType.upsert",
      value: {
        id: "island-reference",
        name: "Inselreferenz (ungefähr)",
        geometry: ["Point"],
        defaultLayer: "references",
        style: {
          marker: { shape: "circle", size: 7, fill: "#d7a84c", stroke: "#172f3d", strokeWidth: 1.5 },
          label: { show: "hover", size: 13, color: "#172f3d", halo: "#fff4d8", offset: [0, -13] },
          states: { selected: { marker: { size: 13, fill: "#fff4d8", stroke: "#b36d28", strokeWidth: 3 } } },
        },
      },
    },
    {
      op: "objectType.upsert",
      value: {
        id: "graticule",
        name: "Gradnetz",
        geometry: ["LineString"],
        defaultLayer: "grid",
        style: { line: { stroke: "#7197a5", width: 0.6, opacity: 0.4 } },
      },
    },
    {
      op: "map.create",
      value: {
        id: MAP_ID,
        name: "Gesamte Karibik",
        bounds: geographicRect(GEO_BOUNDS),
        description: "Reale, generalisierte moderne Küsten; Übersicht ohne historische Häfen und Spiellogik.",
        layers: [
          { id: "grid", name: "Gradnetz", order: 0 },
          { id: "references", name: "Inselreferenzen", order: 1 },
          { id: "fictional", name: "Fiktive Spielorte", order: 2 },
        ],
        metadata: { source: "references/karibik-geografie-v0.1/karibik-land-wgs84.geojson", simplification: "none" },
      },
    },
    ...REGIONS.map((value) => ({ op: "region.create", map: MAP_ID, value, extendBounds: false })),
  ];
  for (const feature of geojson.features) {
    assert.equal(feature.geometry.type, "Polygon");
    operations.push({
      op: "area.create",
      map: MAP_ID,
      value: {
        id: feature.properties.id,
        type: "land",
        name: feature.properties.id,
        geometry: { type: "Polygon", coordinates: feature.geometry.coordinates.map((ring) => ring.map(project)) },
        metadata: { source: feature.properties.source, sourceFeature: feature.properties.id },
      },
    });
  }
  Object.entries(references.results).forEach(([name, reference], i) => {
    operations.push({
      op: "object.create",
      map: MAP_ID,
      value: {
        id: `reference-${i + 1}`,
        type: "island-reference",
        name,
        geometry: { type: "Point", coordinates: project(reference.reference_lonlat) },
        metadata: {
          lonlat: reference.reference_lonlat,
          accuracy: "Approximate island reference, not a port or surveyed location.",
        },
      },
    });
  });
  operations.push({
    op: "object.create",
    map: MAP_ID,
    value: {
      id: "reference-dominica",
      type: "island-reference",
      name: "Dominica",
      geometry: { type: "Point", coordinates: project([-61.36, 15.42]) },
      metadata: { lonlat: [-61.36, 15.42], accuracy: "Approximate island reference, not a port or surveyed location." },
    },
  });
  for (const place of FICTIONAL_PLACES) {
    operations.push({
      op: "object.create",
      map: MAP_ID,
      value: {
        id: place.id,
        type: "fictional-place",
        name: place.name,
        geometry: { type: "Point", coordinates: project(place.lonlat) },
        metadata: {
          ...place,
          fictional: true,
          gameId: place.id,
          source: GAME_SOURCE,
          placement:
            "Owner-approved region; exact point is an illustrative coastal game placement, not a historical location.",
        },
      },
    });
  }
  for (let lon = -100; lon <= -55; lon += 5) {
    operations.push({
      op: "object.create",
      map: MAP_ID,
      value: {
        id: `longitude-${-lon}`,
        type: "graticule",
        name: `${-lon}° W`,
        interactive: false,
        geometry: { type: "LineString", coordinates: [project([lon, 5]), project([lon, 33])] },
      },
    });
  }
  for (let lat = 5; lat <= 30; lat += 5) {
    operations.push({
      op: "object.create",
      map: MAP_ID,
      value: {
        id: `latitude-${lat}`,
        type: "graticule",
        name: `${lat}° N`,
        interactive: false,
        geometry: { type: "LineString", coordinates: [project([-100, lat]), project([-55, lat])] },
      },
    });
  }
  const result = applyOperations(initial, operations);
  if (!result.ok) throw new Error(JSON.stringify(result));
  assert.equal(result.diagnostics.length, 0, JSON.stringify(result.diagnostics));
  return result.state;
}
