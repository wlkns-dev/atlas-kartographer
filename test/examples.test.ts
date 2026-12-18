/**
 * The neutral example's images and bundle are generated from its data
 * (`npm run schemas`). These tests fail if the committed files are stale.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as atlas from "atlas-kartographer";
import { generateExampleAssets } from "../scripts/lib/example-assets.mjs";
import { exampleBundleText, loadExampleState } from "../scripts/lib/example-bundle.mjs";
import { renderDemo } from "../scripts/lib/demo.mjs";
import { extendedState, generateKaribikAssets } from "../scripts/lib/karibik-assets.mjs";
import { readAdapter, readKaribikBundle, renderIntegration } from "../scripts/lib/integration.mjs";

const dir = fileURLToPath(new URL("../examples/neutral-archipelago/", import.meta.url));

describe("neutral-archipelago", () => {
  const state = loadExampleState(dir);

  it("is valid including all asset files", () => {
    expect(atlas.validateProject(state, { assetExists: (p) => existsSync(join(dir, p)) })).toEqual([]);
  });

  it("images are up to date with the map data (run `npm run schemas`)", () => {
    const generated = generateExampleAssets(state, atlas) as Record<string, Uint8Array>;
    expect(Object.keys(generated).sort()).toEqual(atlas.collectAssetPaths(state));
    for (const [path, bytes] of Object.entries(generated)) {
      expect(Buffer.compare(readFileSync(join(dir, path)), Buffer.from(bytes)), path).toBe(0);
    }
  });

  it("the PNG icon is a well-formed PNG", () => {
    const png = readFileSync(join(dir, "assets/icons/waypoint.png"));
    expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(png.readUInt32BE(16)).toBe(32); // IHDR width
    expect(png.subarray(png.length - 8, png.length - 4).toString("latin1")).toBe("IEND");
  });

  it("the committed bundle is up to date and reads back losslessly", () => {
    const file = join(dir, "exports/neutral-archipelago.bundle.json");
    const text = readFileSync(file, "utf8");
    expect(text).toBe(exampleBundleText(dir, atlas));
    const r = atlas.readBundle(text);
    expect(r.ok && r.diagnostics).toEqual([]);
    if (!r.ok) return;
    for (const [path, uri] of Object.entries(r.assets)) {
      expect(Buffer.compare(readFileSync(join(dir, path)), Buffer.from(atlas.fromDataUri(uri).bytes)), path).toBe(0);
    }
    expect(atlas.computeRevision(r.state)).toBe(atlas.computeRevision(state));
  });

  it("the offline demo page is up to date (run `npm run schemas`)", () => {
    const expected = renderDemo({
      atlas: { src: "../../packages/atlas/dist/atlas.iife.js" },
      bundle: readFileSync(join(dir, "exports/neutral-archipelago.bundle.json"), "utf8"),
    });
    expect(readFileSync(join(dir, "demo.html"), "utf8")).toBe(expected);
    expect(() => renderDemo({ atlas: { inline: "x='</script>'" }, bundle: "{}" })).toThrow(/script/);
  });
});

/**
 * Karibik reference (ATLAS-021): game data from Gold & Gischt (welt18.json,
 * docs/integration/GOLD-GISCHT-ANALYSE.md), placeholder charts generated
 * from the land areas, runtime sample and an extension region.
 */
describe("karibik", () => {
  const kdir = fileURLToPath(new URL("../examples/karibik/", import.meta.url));
  const state = loadExampleState(kdir) as { project: atlas.ProjectDefinition; maps: atlas.MapDefinition[] };
  const map = state.maps[0]!;
  const readJson = (p: string) => JSON.parse(readFileSync(join(kdir, p), "utf8"));
  const extension = readJson("operations/inseln-ost.ops.json").operations;
  const land = map.areas.filter((a) => a.type === "land");
  const onLand = (p: atlas.Vec2) => land.some((a) => atlas.pointInPolygon(p, a.geometry));
  const toCoast = (p: atlas.Vec2) =>
    Math.min(
      ...land.flatMap((a) =>
        a.geometry.coordinates.map((ring) => atlas.distanceToGeometry(p, { type: "LineString", coordinates: ring })),
      ),
    );
  // Integration contract §3: object id = game id, game coordinates unchanged, slot kept.
  const GAME = [
    ["ort_port_royal", "Port Royal", "Jamaika", 31, 46, 0],
    ["ort_spanish_town", "Spanish Town", "Jamaika", 22, 59, 1],
    ["ort_havanna", "Havanna", "Kuba", 14, 24, 2],
    ["ort_tortuga", "Tortuga", "Hispaniola", 58, 36, 3],
    ["ort_nassau", "Nassau", "Bahamas", 35, 12, 4],
    ["ort_san_juan", "San Juan", "Puerto Rico", 84, 38, 5],
    ["ort_maracaibo", "Maracaibo", "Venezuela", 56, 86, 6],
    ["ort_santiago", "Santiago de Cuba", "Kuba", 39, 24, 7],
    ["ort_portobelo", "Portobelo", "Panama", 17, 85, 8],
    ["ort_willemstad", "Willemstad", "Curaçao", 71, 68, 9],
    ["ort_cala_azul", "Cala Azul", "Fischerdorf", 13, 43, 10],
    ["ort_nebelschlucht", "Nebelschlucht", "Versteckte Bucht", 87, 57, 11],
  ] as const;
  const places = map.objects.filter((o) => o.id.startsWith("ort_"));
  const MISSION = {
    bounds: { x: 5, y: 5, width: 90, height: 90 },
    notInAreaTypes: ["land", "reef"],
    minDistanceToObjects: { distance: 4, types: ["port"] },
  };

  it("is valid including all asset files, world bounds 0,0,100,100", () => {
    expect(atlas.validateProject(state, { assetExists: (p) => existsSync(join(kdir, p)) })).toEqual([]);
    expect(map.bounds).toEqual({ x: 0, y: 0, width: 100, height: 100 });
    expect(map.regions[0].background.placement).toEqual({ type: "rect", bounds: map.bounds });
  });

  it("holds the twelve places of the game with ids, coordinates and slots", () => {
    expect(
      places.map((o) => [
        o.id,
        o.name,
        o.metadata?.["gebiet"],
        ...(o.geometry.coordinates as atlas.Vec2),
        o.metadata?.["slot"],
      ]),
    ).toEqual(GAME.map((g) => [...g]).sort((a, b) => a[0].localeCompare(b[0])));
    for (const o of places) {
      expect(o.metadata?.["gameId"]).toBe(o.id);
      expect(o.type).toBe(o.id === "ort_spanish_town" ? "inland-town" : "port");
    }
  });

  it("ports lie at a coast, Spanish Town inland, the land road on land", () => {
    for (const o of places) {
      const p = o.geometry.coordinates as atlas.Vec2;
      if (o.type === "port") expect(toCoast(p), o.id).toBeLessThanOrEqual(1.5);
      else expect(onLand(p) && toCoast(p) >= 2, o.id).toBe(true);
    }
    const road = map.objects.find((o) => o.id === "route-landweg-port-royal")!;
    expect((road.geometry.coordinates as atlas.Vec2[]).every((p) => onLand(p))).toBe(true);
  });

  it("the runtime sample restores: current place, planned route at sea, reproducible mission marker", () => {
    const sample = readJson("runtime/sample.state.json");
    const a = atlas.createAtlas({ random: atlas.createSeededRandom("mission-1") });
    expect(a.loadProject(state.project, state.maps)).toEqual([]);
    const mission = a.map("karibik").positions.random(MISSION);
    expect(a.runtime.restore(sample)).toEqual([]);
    const view = a.map("karibik").view();
    expect(view.objects.find((o) => o.id === "ort_port_royal")?.state).toBe("current");
    const marker = view.objects.find((o) => o.id === "mission-1")!;
    expect(mission.ok && mission.position).toEqual(marker.geometry.coordinates);
    expect(onLand(marker.geometry.coordinates as atlas.Vec2)).toBe(false);
    // The planned route touches land only next to the ports it connects.
    const plan = view.objects.find((o) => o.id === "plan")!.geometry.coordinates as atlas.Vec2[];
    const ports = places.map((o) => o.geometry.coordinates as atlas.Vec2);
    for (let i = 1; i < plan.length; i++) {
      const [a0, b0] = [plan[i - 1]!, plan[i]!];
      for (let t = 0; t <= 1; t += 0.02) {
        const p: atlas.Vec2 = [a0[0] + (b0[0] - a0[0]) * t, a0[1] + (b0[1] - a0[1]) * t];
        const nearPort = ports.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 2);
        if (!nearPort) expect(onLand(p), `plan at ${p}`).toBe(false);
      }
    }
  });

  it("the extension region adds land and a port without moving any place", () => {
    const extended = extendedState(state, extension, atlas) as typeof state;
    const emap = extended.maps[0]!;
    expect(emap.bounds).toEqual({ x: 0, y: 0, width: 130, height: 100 });
    for (const o of places) {
      expect(emap.objects.find((e) => e.id === o.id)?.geometry).toEqual(o.geometry);
    }
    expect(atlas.validateProject(extended, { assetExists: (p) => existsSync(join(kdir, p)) })).toEqual([]);
  });

  it("images and bundle are up to date (run `npm run schemas`)", () => {
    const generated = generateKaribikAssets(state, extension, atlas) as Record<string, Uint8Array>;
    expect(Object.keys(generated).sort()).toEqual(atlas.collectAssetPaths(extendedState(state, extension, atlas)));
    for (const [path, bytes] of Object.entries(generated)) {
      expect(Buffer.compare(readFileSync(join(kdir, path)), Buffer.from(bytes)), path).toBe(0);
    }
    const text = readFileSync(join(kdir, "exports/karibik.bundle.json"), "utf8");
    expect(text).toBe(exampleBundleText(kdir, atlas));
    const r = atlas.readBundle(text);
    expect(r.ok && Object.keys(r.assets).sort()).toEqual(["assets/port-royal.svg", "assets/seekarte.svg"]);
  });
});

/** Port Royal town view (ATLAS-022): buildings of the game, own coordinate space, linked to the world map. */
describe("karibik: stadt-port-royal", () => {
  const kdir = fileURLToPath(new URL("../examples/karibik/", import.meta.url));
  const state = loadExampleState(kdir) as { project: atlas.ProjectDefinition; maps: atlas.MapDefinition[] };
  const town = state.maps.find((m) => m.id === "stadt-port-royal")!;
  const world = state.maps.find((m) => m.id === "karibik")!;
  // welt18.json (buildings of ort_port_royal, in game order) and the six hero slots of ui.js town().
  const GAME = [
    ["haus_port_royal_h", "Kai", [16, 78]],
    ["haus_port_royal_m", "Markt", [47, 56]],
    ["tav_0001", "Taverne", [80, 43]],
    ["haus_port_royal_w", "Werft", [31, 42]],
    ["haus_port_royal_b", "Bank", [65, 81]],
    ["haus_port_royal_l", "Lagerhaus", [88, 75]],
    ["haus_port_royal_k", "Kirche", null],
    ["haus_port_royal_g", "Stadttor", null],
    ["tav_0013", "Taverne", null],
  ] as const;
  const gameType = (typeId: string) => state.project.objectTypes?.find((t) => t.id === typeId)?.metadata?.["gameType"];

  it("uses the scene space 0,0,1200,360 and links both ways with the world map", () => {
    expect(town.bounds).toEqual({ x: 0, y: 0, width: 1200, height: 360 });
    expect(town.parent).toEqual({ map: "karibik", object: "ort_port_royal" });
    expect(world.objects.find((o) => o.id === "ort_port_royal")?.links).toEqual([
      { rel: "detail", map: "stadt-port-royal" },
    ]);
  });

  it("holds every building of Port Royal with game id, game type and hero slot", () => {
    expect(town.objects.map((o) => o.id).sort()).toEqual(GAME.map((g) => g[0]).sort());
    for (const [id, type, slot] of GAME) {
      const o = town.objects.find((x) => x.id === id)!;
      expect(gameType(o.type), id).toBe(type);
      expect(o.metadata?.["gameId"]).toBe(id);
      expect(o.metadata?.["heroSlot"] ?? null).toEqual(slot);
    }
  });

  it("buildings stand on land inside the scene, the quay touches the water", () => {
    const water = town.areas.filter((a) => a.type === "water");
    for (const o of town.objects) {
      const g = o.geometry;
      expect(atlas.geometryIntersectsRect(g, town.bounds), o.id).toBe(true);
      if (g.type === "Point")
        expect(
          water.some((a) => atlas.pointInPolygon(g.coordinates, a.geometry)),
          o.id,
        ).toBe(false);
    }
    const kai = town.objects.find((o) => o.type === "kai")!;
    expect(kai.geometry.type).toBe("Polygon");
    expect(water.some((a) => atlas.geometryIntersectsPolygon(kai.geometry, a.geometry))).toBe(true);
  });

  it("an activated building yields its game id (query at the building position)", () => {
    const a = atlas.createAtlas();
    expect(a.loadProject(state.project, state.maps)).toEqual([]);
    const tavern = town.objects.find((o) => o.id === "tav_0001")!;
    const hits = a
      .map("stadt-port-royal")
      .objects.query({ within: { circle: { center: tavern.geometry.coordinates as atlas.Vec2, radius: 1 } } });
    expect(hits.map((o) => o.metadata?.["gameId"])).toEqual(["tav_0001"]);
  });
});

describe("integration example (ATLAS-023)", () => {
  it("the committed page is up to date (run `npm run schemas`)", () => {
    const expected = renderIntegration({
      atlas: { src: "../../packages/atlas/dist/atlas.iife.min.js" },
      adapter: readAdapter(),
      bundle: readKaribikBundle(),
    });
    const file = fileURLToPath(new URL("../examples/integration/index.html", import.meta.url));
    expect(readFileSync(file, "utf8")).toBe(expected);
    expect(() => renderIntegration({ atlas: { src: "x" }, adapter: "</script>", bundle: "{}" })).toThrow(/script/);
  });
});
