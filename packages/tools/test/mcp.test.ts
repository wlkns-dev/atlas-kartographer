import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it } from "vitest";
import { AGENT_GUIDE, createAtlasMcpServer, MAX_STORED_PREVIEWS, runMcpServer, TOOLS } from "../src/index.js";
import { skillBody } from "../../../scripts/lib/agent-guide.mjs";

const example = fileURLToPath(new URL("../../../examples/neutral-archipelago", import.meta.url));
const fixedClock = () => new Date("2026-12-17T12:00:00.000Z");
const temps: string[] = [];
const clients: Client[] = [];
afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close()));
  await Promise.all(temps.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

async function tempDir(): Promise<string> {
  const d = await mkdtemp(join(tmpdir(), "atlas-016-"));
  temps.push(d);
  return d;
}
async function copyExample(): Promise<string> {
  const d = await tempDir();
  await cp(example, d, { recursive: true });
  return d;
}

interface Envelope {
  ok: boolean;
  revision?: string;
  dryRun?: boolean;
  result?: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  changes?: { action: string; kind: string; id: string }[];
  diagnostics?: { severity: string; code: string }[];
  error?: { code: string; message: string; details?: any; hint?: string }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

async function connect(root: string, readOnly = false) {
  const { server, tools } = await createAtlasMcpServer({ root, readOnly, clock: fixedClock });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
  clients.push(client);
  const raw = (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args });
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await raw(name, args);
    if (r.structuredContent)
      return { ...(r.structuredContent as unknown as Envelope), isError: r.isError === true, raw: r };
    return { ok: false, isError: r.isError === true, raw: r } as Envelope & { isError: boolean; raw: typeof r };
  };
  const read = async (uri: string) => (await client.readResource({ uri })).contents[0]!;
  return { client, tools, call, raw, read };
}

async function snapshot(root: string): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  const walk = async (dir: string, prefix: string) => {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      if (e.name === ".atlas" || e.isSymbolicLink()) continue;
      const rel = prefix + e.name;
      if (e.isDirectory()) await walk(join(dir, e.name), `${rel}/`);
      else files[rel] = await readFile(join(dir, e.name), "utf8");
    }
  };
  await walk(root, "");
  return files;
}

const point = (x: number, y: number) => ({ type: "Point", coordinates: [x, y] });
const square = (x: number, y: number, s: number) => ({
  type: "Polygon",
  coordinates: [
    [
      [x, y],
      [x + s, y],
      [x + s, y + s],
      [x, y + s],
      [x, y],
    ],
  ],
});

describe("mcp: server setup", () => {
  it("lists all tools with annotations, and only reading tools when read-only", async () => {
    const p = await copyExample();
    const { client } = await connect(p);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(TOOLS.map((t) => t.name).sort());
    expect(tools).toHaveLength(21);
    for (const t of tools) {
      expect(t.annotations?.readOnlyHint, t.name).toBeTypeOf("boolean");
      expect(t.annotations?.destructiveHint, t.name).toBeTypeOf("boolean");
      expect(t.annotations?.idempotentHint, t.name).toBeTypeOf("boolean");
      expect(t.description!.length, t.name).toBeGreaterThan(20);
    }
    const ro = await connect(p, true);
    const roTools = (await ro.client.listTools()).tools;
    expect(roTools.every((t) => t.annotations?.readOnlyHint)).toBe(true);
    expect(roTools.map((t) => t.name)).toContain("atlas_map_preview");
    expect(roTools.map((t) => t.name)).not.toContain("atlas_batch");
  });

  it("reports a missing project and creates one", async () => {
    const d = await tempDir();
    const { call } = await connect(d);
    const missing = await call("atlas_project_inspect");
    expect(missing).toMatchObject({ ok: false, isError: true, error: { code: "ATLAS_ARGUMENT_INVALID" } });
    expect(missing.error!.hint).toContain("atlas_project_create");
    expect(JSON.stringify(missing)).not.toContain(d); // no absolute paths towards the client
    const created = await call("atlas_project_create", { name: "World", id: "world" });
    expect(created.ok).toBe(true);
    expect((await call("atlas_project_inspect")).result).toMatchObject({ id: "world", name: "World", maps: [] });
    expect((await call("atlas_project_create", { name: "Again" })).error?.code).toBe("ATLAS_WRITE_WOULD_OVERWRITE");

    const n = await tempDir();
    const neutral = await connect(n);
    expect((await neutral.call("atlas_project_create", { name: "Copy", template: "neutral" })).ok).toBe(true);
    expect((await neutral.call("atlas_project_inspect")).result.maps).toHaveLength(2);
    const ro = await connect(await tempDir(), true);
    expect((await ro.call("atlas_validate")).error?.hint).toContain("project directory");
  });

  it("reports a broken project", async () => {
    const p = await copyExample();
    await writeFile(join(p, "maps", "archipelago.map.json"), "{ broken");
    const { call } = await connect(p);
    expect((await call("atlas_validate")).error?.code).toBe("ATLAS_VALIDATION_FAILED");
  });

  it("reloads after external changes", async () => {
    const p = await copyExample();
    const { call } = await connect(p);
    const before = (await call("atlas_project_inspect")).revision;
    const file = join(p, "maps", "archipelago.map.json");
    const map = JSON.parse(await readFile(file, "utf8"));
    map.name = "Renamed outside";
    await writeFile(file, JSON.stringify(map));
    const after = await call("atlas_project_inspect");
    expect(after.revision).not.toBe(before);
    expect(after.result.maps[0].name).toBe("Renamed outside");
    const stale = await call("atlas_map_update", { map: "archipelago", set: { name: "X" }, expectedRevision: before });
    expect(stale.error?.code).toBe("ATLAS_REVISION_CONFLICT");
  });
});

describe("mcp: writing tools", () => {
  // Each case: valid input, invalid input (schema), domain error; dry run leaves files untouched.
  const cases: {
    tool: string;
    valid: Record<string, unknown>;
    invalid: Record<string, unknown>;
    domain: Record<string, unknown>;
    code: string;
  }[] = [
    {
      tool: "atlas_map_create",
      valid: { id: "cave", name: "Cave", bounds: { x: 0, y: 0, width: 100, height: 50 } },
      invalid: { id: "cave", name: "Cave" },
      domain: { id: "archipelago", name: "Dup", bounds: { x: 0, y: 0, width: 10, height: 10 } },
      code: "ATLAS_ID_DUPLICATE",
    },
    {
      tool: "atlas_map_update",
      valid: { map: "archipelago", set: { name: "Isles" } },
      invalid: { map: "archipelago", set: { name: 5 } },
      domain: { map: "nowhere", set: { name: "x" } },
      code: "ATLAS_MAP_UNKNOWN",
    },
    {
      tool: "atlas_region_create",
      valid: { map: "archipelago", id: "north", bounds: { x: 0, y: 0, width: 1000, height: 100 } },
      invalid: { map: "archipelago", id: "north", bounds: { x: 0, y: 0, width: -1, height: 1 } },
      domain: { map: "archipelago", id: "east" },
      code: "ATLAS_ID_DUPLICATE",
    },
    {
      tool: "atlas_region_update",
      valid: { map: "archipelago", id: "east", set: { name: "Far East" } },
      invalid: { map: "archipelago", id: "east", set: { colour: "red" } },
      domain: { map: "archipelago", id: "south", set: { name: "x" } },
      code: "ATLAS_REF_UNKNOWN",
    },
    {
      tool: "atlas_object_create",
      valid: { map: "archipelago", object: { type: "waypoint", name: "Buoy", geometry: point(400, 300) } },
      invalid: { map: "archipelago", object: { type: "waypoint", name: "Buoy", geometry: point(1, 1), size: 3 } },
      domain: { map: "archipelago", object: { type: "dragon", name: "D", geometry: point(1, 1) } },
      code: "ATLAS_VALIDATION_FAILED",
    },
    {
      tool: "atlas_object_update",
      valid: { map: "archipelago", id: "eastport", set: { geometry: point(700, 260) } },
      invalid: { map: "archipelago", id: "eastport", set: { visible: "yes" } },
      domain: { map: "archipelago", id: "atlantis", set: { name: "x" } },
      code: "ATLAS_OBJECT_UNKNOWN",
    },
    {
      tool: "atlas_object_delete",
      valid: { map: "archipelago", ids: ["reef-buoy"] },
      invalid: { map: "archipelago", ids: [] },
      domain: { map: "archipelago", ids: ["reef-buoy", "atlantis"] },
      code: "ATLAS_OBJECT_UNKNOWN",
    },
    {
      tool: "atlas_area_create",
      valid: { map: "archipelago", area: { type: "hazard", name: "Rocks", geometry: square(10, 10, 20) } },
      invalid: { map: "archipelago", area: { type: "hazard", name: "Rocks", geometry: point(1, 1) } },
      domain: { map: "archipelago", area: { type: "lava", name: "L", geometry: square(10, 10, 20) } },
      code: "ATLAS_VALIDATION_FAILED",
    },
    {
      tool: "atlas_area_update",
      valid: { map: "archipelago", id: "isle-north", set: { name: "Isle of the North" } },
      invalid: { map: "archipelago", id: "isle-north", set: { geometry: "square" } },
      domain: { map: "archipelago", id: "isle-west", set: { name: "x" } },
      code: "ATLAS_REF_UNKNOWN",
    },
    {
      tool: "atlas_area_delete",
      valid: { map: "archipelago", ids: ["isle-south"] },
      invalid: { map: "archipelago" },
      domain: { map: "archipelago", ids: ["isle-west"] },
      code: "ATLAS_REF_UNKNOWN",
    },
    {
      tool: "atlas_batch",
      valid: { operations: [{ op: "object.remove", map: "archipelago", id: "reef-buoy" }] },
      invalid: { operations: "all of them" },
      domain: { operations: [{ op: "object.remove", map: "archipelago", id: "atlantis" }] },
      code: "ATLAS_OBJECT_UNKNOWN",
    },
  ];

  for (const c of cases) {
    it(`${c.tool}: valid, invalid, domain error, dry run`, async () => {
      const p = await copyExample();
      const { call } = await connect(p);
      const before = await snapshot(p);

      const dry = await call(c.tool, { ...c.valid, dryRun: true });
      expect(dry.ok, JSON.stringify(dry.error)).toBe(true);
      expect(dry.dryRun).toBe(true);
      expect(dry.changes!.length).toBeGreaterThan(0);
      expect(await snapshot(p)).toEqual(before);

      const bad = await call(c.tool, c.invalid);
      expect(bad.isError).toBe(true);
      expect(JSON.stringify(bad.raw.content)).toMatch(/Input validation error|ATLAS_SCHEMA_INVALID/);

      const domain = await call(c.tool, c.domain);
      expect(domain.isError).toBe(true);
      expect(domain.error?.code).toBe(c.code);
      expect(await snapshot(p)).toEqual(before);

      const ok = await call(c.tool, c.valid);
      expect(ok.ok, JSON.stringify(ok.error)).toBe(true);
      expect(ok.revision).not.toBe(dry.result.previousRevision);
      expect(await snapshot(p)).not.toEqual(before);
      const journal = await readFile(join(p, ".atlas", "journal.jsonl"), "utf8");
      expect(journal).toContain(`mcp:${c.tool}`);
    });
  }

  it("atlas_object_create and atlas_area_create assign ids", async () => {
    const p = await copyExample();
    const { call } = await connect(p);
    const o = await call("atlas_object_create", {
      map: "archipelago",
      object: { type: "waypoint", name: "W", geometry: point(1, 1) },
    });
    expect(o.result.id).toBe("waypoint-1");
    const a = await call("atlas_area_create", {
      map: "archipelago",
      area: { type: "hazard", name: "H", geometry: square(1, 1, 5) },
    });
    expect(a.result.id).toMatch(/^hazard-\d+$/);
  });

  it("atlas_batch is atomic and reports the failing operation", async () => {
    const p = await copyExample();
    const { call } = await connect(p);
    const before = await snapshot(p);
    const r = await call("atlas_batch", {
      operations: [
        {
          op: "object.create",
          map: "archipelago",
          value: { id: "a1", type: "waypoint", name: "A", geometry: point(1, 1) },
        },
        { op: "object.update", map: "archipelago", id: "a1", set: { geometry: point(2, 2) } },
        { op: "object.remove", map: "archipelago", id: "atlantis" },
        { op: "object.remove", map: "archipelago", id: "eastport" },
      ],
    });
    expect(r.error?.code).toBe("ATLAS_OBJECT_UNKNOWN");
    expect(r.error?.details.failedIndex).toBe(2);
    expect(await snapshot(p)).toEqual(before);

    const typo = await call("atlas_batch", { operations: [{ op: "object.delete", map: "archipelago", id: "x" }] });
    expect(typo.error?.code).toBe("ATLAS_SCHEMA_INVALID");
    expect(typo.error?.hint).toContain("object.");

    const later = await call("atlas_batch", {
      operations: [
        { op: "objectType.upsert", value: { id: "wreck", name: "Wreck", geometry: ["Point"] } },
        {
          op: "object.create",
          map: "archipelago",
          value: { id: "w1", type: "wreck", name: "W", geometry: point(5, 5) },
        },
      ],
    });
    expect(later.ok, JSON.stringify(later.error)).toBe(true);
    expect(later.changes!.map((ch) => ch.kind)).toEqual(["objectType", "object"]);

    const conflict = await call("atlas_batch", {
      operations: [{ op: "object.remove", map: "archipelago", id: "w1" }],
      expectedRevision: "r-0000",
    });
    expect(conflict.error?.code).toBe("ATLAS_REVISION_CONFLICT");

    const outOfBounds = await call("atlas_batch", {
      operations: [{ op: "object.update", map: "archipelago", id: "w1", set: { layer: "nope" } }],
    });
    expect(outOfBounds.ok).toBe(false);
    const unchecked = await call("atlas_batch", {
      operations: [{ op: "object.update", map: "archipelago", id: "w1", set: { layer: "nope" } }],
      validation: "none",
      dryRun: true,
    });
    expect(unchecked.ok).toBe(true);
  });

  it("creates regions with backgrounds and updates them", async () => {
    const p = await copyExample();
    await writeFile(
      join(p, "assets", "cave.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100"/></svg>',
    );
    const { call } = await connect(p);
    const r = await call("atlas_region_create", {
      map: "archipelago",
      id: "cave",
      bounds: { x: 0, y: 0, width: 400, height: 200 },
      background: { asset: "assets/cave.svg" },
    });
    expect(r.ok, JSON.stringify(r.error)).toBe(true);
    const map = JSON.parse(await readFile(join(p, "maps", "archipelago.map.json"), "utf8"));
    expect(map.regions.find((x: { id: string }) => x.id === "cave").background).toMatchObject({
      width: 200,
      height: 100,
      placement: { type: "rect", bounds: { width: 400 } },
    });
    const moved = await call("atlas_region_update", {
      map: "archipelago",
      id: "cave",
      set: { background: { asset: "assets/cave.svg", opacity: 0.5 } },
    });
    expect(moved.ok, JSON.stringify(moved.error)).toBe(true);
    const affine = await call("atlas_region_update", {
      map: "archipelago",
      id: "east",
      set: {
        background: { asset: "assets/cave.svg", placement: { type: "affine", matrix: [400, 0, 0, 200, 500, 0] } },
      },
    });
    expect(affine.ok, JSON.stringify(affine.error)).toBe(true);
    expect((await call("atlas_region_update", { map: "archipelago", id: "cave", set: { background: null } })).ok).toBe(
      true,
    );
    const missing = await call("atlas_region_create", {
      map: "archipelago",
      id: "ghost",
      background: { asset: "assets/none.png" },
    });
    expect(missing.error?.code).toBe("ATLAS_ASSET_MISSING");
    await writeFile(join(p, "assets", "noise.png"), "not an image");
    const unreadable = await call("atlas_region_create", {
      map: "archipelago",
      id: "noise",
      background: { asset: "assets/noise.png" },
    });
    expect(unreadable.error?.code).toBe("ATLAS_ARGUMENT_INVALID");
    const sized = await call("atlas_region_create", {
      map: "archipelago",
      id: "noise",
      background: { asset: "assets/noise.png", width: 10, height: 10 },
      dryRun: true,
    });
    expect(sized.ok).toBe(true);
  });
});

describe("mcp: reading tools", () => {
  it("queries objects with pagination and filters", async () => {
    const p = await copyExample();
    const { call } = await connect(p);
    const first = await call("atlas_object_query", { map: "archipelago", limit: 2 });
    expect(first.result.total).toBe(5);
    expect(first.result.objects).toHaveLength(2);
    const second = await call("atlas_object_query", { map: "archipelago", limit: 2, cursor: first.result.nextCursor });
    expect(second.result.objects[0].id).not.toBe(first.result.objects[0].id);
    const last = await call("atlas_object_query", { map: "archipelago", limit: 2, cursor: second.result.nextCursor });
    expect(last.result.objects).toHaveLength(1);
    expect(last.result.nextCursor).toBeUndefined();
    expect((await call("atlas_object_query", { map: "archipelago", cursor: "bogus" })).error?.code).toBe(
      "ATLAS_ARGUMENT_INVALID",
    );
    const near = await call("atlas_object_query", {
      map: "archipelago",
      within: { circle: { center: [760, 250], radius: 500 } },
    });
    expect(near.result.objects[0].id).toBe("eastport");
    const typed = await call("atlas_object_query", { map: "archipelago", types: ["settlement"], text: "north" });
    expect(typed.result.objects.map((o: { id: string }) => o.id)).toEqual(["northhaven"]);
    expect((await call("atlas_object_query", { map: "nowhere" })).error?.code).toBe("ATLAS_MAP_UNKNOWN");
  });

  it("transforms coordinates between all spaces", async () => {
    const p = await copyExample();
    const { call } = await connect(p);
    const img = await call("atlas_coords_transform", {
      map: "archipelago",
      from: "world",
      to: "image",
      region: "east",
      points: [[750, 300]],
    });
    expect(img.result.points).toEqual([[0.5, 0.5]]);
    const px = await call("atlas_coords_transform", {
      map: "archipelago",
      from: "pixel",
      to: "world",
      region: "east",
      points: [[250, 300]],
    });
    expect(px.result.points).toEqual([[750, 300]]);
    const preview = await call("atlas_map_preview", { map: "archipelago", width: 500, format: "svg" });
    const projection = preview.result.projection.worldToPixel;
    const there = await call("atlas_coords_transform", {
      map: "archipelago",
      from: "world",
      to: "preview",
      previewProjection: projection,
      points: [[500, 300]],
    });
    const back = await call("atlas_coords_transform", {
      map: "archipelago",
      from: "preview",
      to: "image",
      region: "east",
      previewProjection: projection,
      points: there.result.points,
    });
    expect(back.result.points[0][0]).toBeCloseTo(0, 9);
    expect(back.result.points[0][1]).toBeCloseTo(0.5, 9);
    const worldToPixel = await call("atlas_coords_transform", {
      map: "archipelago",
      from: "image",
      to: "pixel",
      region: "east",
      points: [[1, 1]],
    });
    expect(worldToPixel.result.points).toEqual([[500, 600]]);
    expect(
      (await call("atlas_coords_transform", { map: "archipelago", from: "world", to: "image", points: [[1, 1]] })).error
        ?.code,
    ).toBe("ATLAS_ARGUMENT_INVALID");
    expect(
      (await call("atlas_coords_transform", { map: "archipelago", from: "preview", to: "world", points: [[1, 1]] }))
        .error?.code,
    ).toBe("ATLAS_ARGUMENT_INVALID");
  });

  it("validates and draws positions deterministically", async () => {
    const p = await copyExample();
    const { call } = await connect(p);
    const ok = await call("atlas_position_validate", {
      map: "archipelago",
      position: [760, 250],
      constraints: { inAreaTypes: ["land"] },
    });
    expect(ok.result.valid).toBe(true);
    const bad = await call("atlas_position_validate", {
      map: "archipelago",
      position: [5, 5],
      constraints: { inAreaTypes: ["land"], minDistanceTo: [{ point: [0, 0], distance: 100 }] },
    });
    expect(bad.ok).toBe(true);
    expect(bad.result.valid).toBe(false);
    expect(bad.result.checks.filter((c: { ok: boolean }) => !c.ok)).toHaveLength(2);
    expect((await call("atlas_position_validate", { map: "archipelago", position: [1, 1] })).result.valid).toBe(true);

    const args = {
      map: "archipelago",
      seed: "harbor",
      count: 3,
      constraints: { inAreaTypes: ["land"] },
      minSpacing: 10,
    };
    const a = await call("atlas_position_random", args);
    const b = await call("atlas_position_random", args);
    expect(a.result.ok).toBe(true);
    expect(a.result.results).toEqual(b.result.results);
    const c = await call("atlas_position_random", { ...args, seed: 7 });
    expect(c.result.results).not.toEqual(a.result.results);
    const exhausted = await call("atlas_position_random", {
      map: "archipelago",
      seed: 1,
      constraints: { bounds: { x: 0, y: 0, width: 5, height: 5 }, inAreaTypes: ["land"] },
      maxAttempts: 10,
    });
    expect(exhausted.ok).toBe(true);
    expect(exhausted.result.ok).toBe(false);
    expect(exhausted.result.results[0].rejectedBy).toBeDefined();
    expect((await call("atlas_position_random", { map: "archipelago", seed: 1 })).result.ok).toBe(true);
  });

  it("validates the project", async () => {
    const p = await copyExample();
    const { call } = await connect(p);
    expect((await call("atlas_validate")).result).toMatchObject({ valid: true, errors: 0 });
    await call("atlas_batch", {
      operations: [{ op: "object.update", map: "archipelago", id: "eastport", set: { geometry: point(5000, 5000) } }],
    });
    const strict = await call("atlas_validate", { strict: true });
    expect(strict.result.warnings).toBeGreaterThan(0);
    expect(strict.result.valid).toBe(false);
    expect(strict.diagnostics!.some((d) => d.code === "ATLAS_OBJECT_OUT_OF_BOUNDS")).toBe(true);
  });

  it("renders previews as images and keeps them as resources", async () => {
    const p = await copyExample();
    const { call, raw, read, client } = await connect(p);
    const r = await raw("atlas_map_preview", {
      map: "archipelago",
      width: 400,
      grid: true,
      ids: true,
      diagnostics: true,
      view: { region: "east" },
    });
    const image = (r.content as { type: string; mimeType?: string; data?: string }[]).find((c) => c.type === "image");
    expect(image?.mimeType).toBe("image/png");
    expect(Buffer.from(image!.data!, "base64").subarray(1, 4).toString()).toBe("PNG");
    const meta = (r.structuredContent as unknown as Envelope).result;
    expect(meta.width).toBe(400);
    expect(meta.file).toMatch(/^\.atlas\/previews\/archipelago-[0-9a-f]{12}\.png$/);
    const stored = await read(meta.resource);
    expect(stored.mimeType).toBe("image/png");
    expect("blob" in stored).toBe(true);
    const listed = (await client.listResources()).resources.map((x) => x.uri);
    expect(listed).toContain(meta.resource);

    const svg = await call("atlas_map_preview", {
      map: "archipelago",
      format: "svg",
      view: { x: 0, y: 0, width: 100, height: 100 },
    });
    expect(svg.ok).toBe(true);
    expect((await read(svg.result.resource)).text).toContain("<svg");
    for (let i = 0; i < MAX_STORED_PREVIEWS + 2; i++)
      await call("atlas_map_preview", { map: "archipelago", format: "svg", width: 100 + i });
    expect((await client.listResources()).resources.filter((x) => x.uri.startsWith("atlas://previews/")).length).toBe(
      MAX_STORED_PREVIEWS,
    );
    await expect(read("atlas://previews/none.png")).rejects.toThrow(/No preview/);
    expect((await call("atlas_map_preview", { map: "archipelago", view: { region: "nowhere" } })).ok).toBe(false);

    const ro = await connect(p, true);
    const roPreview = await ro.call("atlas_map_preview", { map: "archipelago", format: "svg", width: 100 });
    expect(roPreview.ok).toBe(true);
    expect(roPreview.result.file).toBeUndefined();
  });
});

describe("mcp: export", () => {
  it("exports bundles and project copies under exports/ only", async () => {
    const p = await copyExample();
    const { call } = await connect(p);
    const exists = await call("atlas_export", { embedAssets: true });
    expect(exists.error?.code).toBe("ATLAS_WRITE_WOULD_OVERWRITE");
    expect((await call("atlas_export", { embedAssets: true, overwrite: true })).ok).toBe(true);
    const dry = await call("atlas_export", { target: "exports/new.bundle.json", dryRun: true });
    expect(dry.result.written).toBe(false);
    const copy = await call("atlas_export", { format: "project" });
    expect(copy.result.files.length).toBeGreaterThan(3);
    const again = await call("atlas_export", { format: "project", dryRun: true, target: "exports/other" });
    expect(again.ok).toBe(true);
    for (const target of ["../outside.json", "exports/../../outside.json", "maps/archipelago.map.json"])
      expect((await call("atlas_export", { target })).error?.code, target).toMatch(/ATLAS_PATH_OUTSIDE_PROJECT/);
    expect((await call("atlas_export", { format: "project", target: "maps" })).error?.code).toBe(
      "ATLAS_PATH_OUTSIDE_PROJECT",
    );
  });
});

describe("mcp: path traversal", () => {
  it("rejects paths outside the project in every path parameter", async () => {
    const p = await copyExample();
    const outside = await tempDir();
    await writeFile(join(outside, "secret.svg"), '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>');
    await symlink(outside, join(p, "assets", "link"));
    const { call } = await connect(p);
    const before = await snapshot(p);
    const assets = [
      "../secret.svg",
      "assets/../../secret.svg",
      "%2e%2e/secret.svg",
      "assets/%2E%2E/%2e%2e/secret.svg",
      `${outside}/secret.svg`,
      "/etc/passwd",
      "C:\\Windows\\win.ini",
      "assets\\..\\..\\secret.svg",
      "assets/secret\u0000.svg",
      "assets/link/secret.svg",
    ];
    for (const asset of assets) {
      const r = await call("atlas_region_create", { map: "archipelago", id: "evil", background: { asset } });
      expect(r.isError, asset).toBe(true);
      expect(r.error?.code ?? "schema", asset).toMatch(/ATLAS_PATH_OUTSIDE_PROJECT|ATLAS_ASSET_PATH_INVALID|schema/);
    }
    for (const target of [
      "/tmp/x.json",
      "exports/../../x.json",
      "exports/%2e%2e/%2e%2e/x.json",
      "exports\\..\\..\\x.json",
    ]) {
      const r = await call("atlas_export", { target });
      expect(r.isError, target).toBe(true);
    }
    expect(await snapshot(p)).toEqual(before);
  });
});

describe("mcp: resources", () => {
  it("serves project, maps, objects, areas, types, schemas, validation and guide", async () => {
    const p = await copyExample();
    const { client, read } = await connect(p);
    const uris = (await client.listResources()).resources.map((r) => r.uri);
    for (const uri of [
      "atlas://project",
      "atlas://types",
      "atlas://validation",
      "atlas://guide",
      "atlas://maps/archipelago",
      "atlas://maps/archipelago/objects",
      "atlas://maps/harbor-town/areas",
      "atlas://schemas/operations",
    ])
      expect(uris).toContain(uri);
    const templates = (await client.listResourceTemplates()).resourceTemplates.map((t) => t.uriTemplate);
    expect(templates).toContain("atlas://maps/{map}/objects");

    expect((await read("atlas://project")).text).toBe(await readFile(join(p, "atlas.project.json"), "utf8"));
    const map = JSON.parse((await read("atlas://maps/archipelago")).text as string);
    expect(map.objects).toBeUndefined();
    expect(map.regions).toHaveLength(2);
    expect(JSON.parse((await read("atlas://maps/archipelago/objects")).text as string)).toHaveLength(5);
    expect(JSON.parse((await read("atlas://maps/archipelago/areas")).text as string)).toHaveLength(5);
    expect(JSON.parse((await read("atlas://types")).text as string).objectTypes.length).toBeGreaterThan(0);
    const schema = JSON.parse((await read("atlas://schemas/map")).text as string);
    expect(schema.$schema).toContain("json-schema.org");
    expect(JSON.parse((await read("atlas://validation")).text as string).diagnostics).toEqual([]);
    expect((await read("atlas://guide")).text).toBe(AGENT_GUIDE);
    // The guide is the agent skill (docs/mcp/SKILL.md) without its front matter.
    const skill = await readFile(fileURLToPath(new URL("../../../docs/mcp/SKILL.md", import.meta.url)), "utf8");
    expect(skill.startsWith("---\nname: atlas-maps\n")).toBe(true);
    expect(AGENT_GUIDE).toBe(skillBody(skill));
    for (const tool of TOOLS) expect(AGENT_GUIDE, `skill mentions ${tool.name}`).toContain(tool.name);
    await expect(read("atlas://schemas/nope")).rejects.toThrow(/Unknown schema/);
    await expect(read("atlas://maps/nowhere")).rejects.toThrow(/Unknown map/);
  });

  it("lists no map resources without a project", async () => {
    const { client } = await connect(await tempDir());
    const uris = (await client.listResources()).resources.map((r) => r.uri);
    expect(uris.some((u) => u.startsWith("atlas://maps/"))).toBe(false);
    expect(uris).toContain("atlas://schemas/operations");
  });
});

describe("mcp: stdio", () => {
  async function stdioServer(argv: string[], cwd: string) {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    let out = "";
    let err = "";
    stdout.on("data", (c: Buffer) => (out += c.toString()));
    stderr.on("data", (c: Buffer) => (err += c.toString()));
    const code = await runMcpServer(argv, { stdout, stderr, cwd, transport: [stdin, stdout] });
    return { code, stdin, out: () => out, err: () => err };
  }

  it("speaks JSON-RPC on stdout only, also with debug logging", async () => {
    const p = await copyExample();
    const s = await stdioServer(["--log-level", "debug"], p);
    expect(s.code).toBeUndefined();
    const send = (m: unknown) => s.stdin.write(`${JSON.stringify(m)}\n`);
    send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } },
    });
    send({ jsonrpc: "2.0", method: "notifications/initialized" });
    send({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "atlas_project_inspect", arguments: {} } });
    send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "atlas_validate", arguments: { strict: 1 } } });
    send({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "atlas_object_query", arguments: { map: "x" } },
    });
    for (let i = 0; i < 200 && s.out().split("\n").filter(Boolean).length < 4; i++)
      await new Promise((r) => setTimeout(r, 10));
    s.stdin.end();
    const lines = s.out().split("\n").filter(Boolean);
    expect(lines).toHaveLength(4);
    for (const line of lines) expect(JSON.parse(line)).toMatchObject({ jsonrpc: "2.0" });
    const logs = s.err().split("\n").filter(Boolean);
    expect(logs.length).toBeGreaterThan(2);
    for (const line of logs) expect(JSON.parse(line)).toHaveProperty("level");
    expect(s.err()).toContain("tool ok");
  });

  it("handles help, version and bad arguments", async () => {
    const d = await tempDir();
    expect((await stdioServer(["--help"], d)).code).toBe(0);
    expect((await stdioServer(["--version"], d)).err()).toMatch(/^\d+\.\d+/);
    expect((await stdioServer(["--bogus"], d)).code).toBe(2);
    expect((await stdioServer(["--log-level", "loud"], d)).code).toBe(2);
    expect((await stdioServer(["-p", join(d, "missing")], d)).code).toBe(4);
  });
});

describe("mcp: agent workflow (brief §19, steps 1–11)", () => {
  it("builds, checks, fixes and exports a map without the editor", async () => {
    const d = await tempDir();
    const { call } = await connect(d);
    const must = async (tool: string, args: Record<string, unknown> = {}) => {
      const r = await call(tool, args);
      expect(r.ok, `${tool}: ${JSON.stringify(r.error)}`).toBe(true);
      return r;
    };
    // 1. project
    await must("atlas_project_create", { name: "Coast", id: "coast" });
    await must("atlas_batch", {
      operations: [
        { op: "objectType.upsert", value: { id: "town", name: "Town", geometry: ["Point"] } },
        { op: "objectType.upsert", value: { id: "route", name: "Route", geometry: ["LineString"] } },
        { op: "areaType.upsert", value: { id: "land", name: "Land" } },
        { op: "areaType.upsert", value: { id: "reef", name: "Reef" } },
      ],
    });
    await must("atlas_map_create", { id: "coast", name: "Coast", bounds: { x: 0, y: 0, width: 1000, height: 500 } });
    // 2. asset (placed in the project by the user)
    await mkdir(join(d, "assets"));
    await writeFile(
      join(d, "assets", "coast.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="1000"><rect width="2000" height="1000" fill="#acd"/></svg>',
    );
    // 3. region with background
    await must("atlas_region_create", { map: "coast", id: "main", background: { asset: "assets/coast.svg" } });
    // 4. areas
    await must("atlas_area_create", {
      map: "coast",
      area: { id: "mainland", type: "land", name: "Mainland", geometry: square(0, 0, 500) },
    });
    await must("atlas_area_create", {
      map: "coast",
      area: { id: "shoal", type: "reef", name: "Shoal", geometry: square(100, 100, 50) },
    });
    // 5. objects (one deliberately outside the map)
    await must("atlas_object_create", {
      map: "coast",
      object: { id: "port", type: "town", name: "Port", geometry: point(300, 300) },
    });
    await must("atlas_object_create", {
      map: "coast",
      object: { id: "lost", type: "town", name: "Lost", geometry: point(1500, 300) },
    });
    await must("atlas_object_create", {
      map: "coast",
      object: {
        id: "road",
        type: "route",
        name: "Road",
        geometry: {
          type: "LineString",
          coordinates: [
            [300, 300],
            [450, 50],
          ],
        },
      },
    });
    // 6. validate positions
    const pos = await must("atlas_position_validate", {
      map: "coast",
      position: [125, 125],
      constraints: { inAreaTypes: ["land"], notInAreaTypes: ["reef"] },
    });
    expect(pos.result.valid).toBe(false);
    // 7. random objects
    const random = await must("atlas_position_random", {
      map: "coast",
      seed: "villages",
      count: 3,
      constraints: { inAreaTypes: ["land"], notInAreaTypes: ["reef"], minDistanceToObjects: { distance: 40 } },
      minSpacing: 40,
    });
    await must("atlas_batch", {
      operations: random.result.results.map((r: { position: number[] }, i: number) => ({
        op: "object.create",
        map: "coast",
        value: {
          id: `village-${i + 1}`,
          type: "town",
          name: `Village ${i + 1}`,
          geometry: point(r.position[0]!, r.position[1]!),
        },
      })),
    });
    // 8. preview
    const preview = await must("atlas_map_preview", {
      map: "coast",
      width: 600,
      grid: true,
      ids: true,
      diagnostics: true,
    });
    expect(preview.result.warnings).toEqual(["findings outside the view (not numbered): lost"]);
    // 9. find and fix the error
    const report = await must("atlas_validate", { strict: true });
    expect(report.result.valid).toBe(false);
    expect(report.diagnostics!.map((x) => x.code)).toContain("ATLAS_OBJECT_OUT_OF_BOUNDS");
    await must("atlas_object_update", { map: "coast", id: "lost", set: { geometry: point(900, 300) } });
    // 10. validate again
    expect((await must("atlas_validate", { strict: true })).result.valid).toBe(true);
    // 11. export
    const exported = await must("atlas_export", { embedAssets: true });
    const bundle = JSON.parse(await readFile(join(d, exported.result.file), "utf8"));
    expect(bundle.maps[0].objects).toHaveLength(6);
    expect(Object.keys(bundle.assets)).toEqual(["assets/coast.svg"]);
  });
});
