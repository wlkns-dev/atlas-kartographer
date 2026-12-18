import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { applyAffine, distanceToGeometry, pointInPolygon, type Vec2 } from "atlas-kartographer";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { controlImageProject, createAtlasMcpServer, openProject, renderControlImage, runCli } from "../src/index.js";

const example = fileURLToPath(new URL("../../../examples/neutral-archipelago", import.meta.url));
const temps: string[] = [];
const clients: Client[] = [];
afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close()));
});
afterAll(async () => {
  await Promise.all(temps.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

async function copyExample(): Promise<string> {
  const d = await mkdtemp(join(tmpdir(), "atlas-027-"));
  temps.push(d);
  await cp(example, d, { recursive: true });
  return d;
}

async function state() {
  const opened = await openProject(example);
  if (!opened.ok) throw new Error("example does not open");
  return opened.project.state();
}

/** RGBA pixels of a PNG, decoded by resvg (no extra dependency). */
function pixels(png: Uint8Array, width: number, height: number): Uint8Array {
  const b64 = Buffer.from(png).toString("base64");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}"><image width="${width}" height="${height}" xlink:href="data:image/png;base64,${b64}"/></svg>`;
  return new Uint8Array(new Resvg(svg).render().pixels);
}

const colorsOf = (px: Uint8Array) => {
  const set = new Set<string>();
  for (let i = 0; i < px.length; i += 4) set.add(`${px[i]},${px[i + 1]},${px[i + 2]},${px[i + 3]}`);
  return [...set].sort();
};

describe("control images as PNG", () => {
  it("a land mask matches point-in-polygon at every pixel, also stretched to another aspect ratio", async () => {
    const s = await state();
    const map = s.maps.find((m) => m.id === "archipelago")!;
    const land = map.areas.filter((a) => a.type === "land").map((a) => a.geometry);
    for (const [width, height, fit] of [
      [250, 150, "contain"],
      [300, 300, "stretch"],
      [200, 300, "contain"],
    ] as const) {
      const r = await renderControlImage(s, { map: "archipelago", areaTypes: ["land"], width, height, fit });
      expect([r.width, r.height]).toEqual([width, height]);
      const px = pixels(r.png!, width, height);
      expect(colorsOf(px)).toEqual(["0,0,0,255", "255,255,255,255"]);
      const pxSize = Math.max(Math.abs(r.projection.pixelToWorld[0]), Math.abs(r.projection.pixelToWorld[3]));
      let wrong = 0;
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const w = applyAffine(r.projection.pixelToWorld, [x + 0.5, y + 0.5]) as Vec2;
          const inside = land.some((g) => pointInPolygon(w, g, 0));
          const white = px[(y * width + x) * 4] === 255;
          if (inside === white) continue;
          // Only pixels on an outline may differ.
          const edge = Math.min(
            ...land.flatMap((g) =>
              g.coordinates.map((ring) => distanceToGeometry(w, { type: "LineString", coordinates: ring })),
            ),
          );
          if (edge > pxSize) wrong++;
        }
      expect(wrong, `${width}×${height} ${fit}`).toBe(0);
    }
  });

  it("segments contain exactly the legend colours; lines are smoothed", async () => {
    const s = await state();
    const seg = await renderControlImage(s, {
      map: "archipelago",
      kind: "segments",
      width: 200,
      colors: { land: "#00ff00", hazard: "#ff0000" },
    });
    expect(seg.legend.map((l) => [l.type, l.color])).toEqual([
      ["hazard", "#ff0000"],
      ["land", "#00ff00"],
    ]);
    expect(colorsOf(pixels(seg.png!, seg.width, seg.height))).toEqual(["0,0,0,255", "0,255,0,255", "255,0,0,255"]);
    const lines = await renderControlImage(s, { map: "archipelago", kind: "lines", width: 200 });
    expect(colorsOf(pixels(lines.png!, lines.width, lines.height)).length).toBeGreaterThan(2);
  });

  it("is deterministic and can return SVG only", async () => {
    const s = await state();
    const a = await renderControlImage(s, { map: "archipelago", width: 120 });
    const b = await renderControlImage(s, { map: "archipelago", width: 120 });
    expect(Buffer.from(a.png!).equals(Buffer.from(b.png!))).toBe(true);
    const svg = await renderControlImage(s, { map: "archipelago", width: 120, format: "svg" });
    expect(svg.png).toBeUndefined();
    expect(svg.svg).toBe(a.svg);
    await expect(renderControlImage(s, { map: "archipelago", format: "jpg" as "png" })).rejects.toMatchObject({
      code: "ATLAS_ARGUMENT_INVALID",
    });
  });

  it("project images are stored under .atlas/previews/", async () => {
    const d = await copyExample();
    const opened = await openProject(d);
    if (!opened.ok) throw new Error("copy does not open");
    const r = await controlImageProject(opened.project, { map: "archipelago", width: 64 });
    expect(r.file).toMatch(/^\.atlas\/previews\/archipelago-mask-[0-9a-f]{12}\.png$/);
    expect(existsSync(join(d, r.file!))).toBe(true);
    expect((await controlImageProject(opened.project, { map: "archipelago", width: 64, save: false })).file).toBe(
      undefined,
    );
  });
});

async function atlas(cwd: string, argv: string[]) {
  let out = "";
  let err = "";
  const code = await runCli(argv, { stdout: (s) => void (out += s), stderr: (s) => void (err += s), cwd });
  return { code, out, err };
}

describe("atlas control-image", () => {
  it("writes the image where asked, protects existing files and honours --dry-run", async () => {
    const d = await copyExample();
    const args = ["-p", d, "control-image", "archipelago", "--area-types", "land", "--width", "300", "--height", "300"];
    const r = await atlas(d, [...args, "--fit", "stretch", "-o", "out/land.png"]);
    expect(r.code, r.err).toBe(0);
    expect(r.out).toContain("(300×300, mask)");
    expect(r.out).toContain("covers world x=0 y=0 width=1000 height=600");
    expect(r.out).toContain("placement: --placement affine --matrix 1000,0,0,600,0,0");
    const png = await readFile(join(d, "out/land.png"));
    expect([...png.subarray(1, 4)].map((c) => String.fromCharCode(c)).join("")).toBe("PNG");
    expect((await atlas(d, [...args, "-o", "out/land.png"])).code).toBe(4);
    const dry = await atlas(d, ["--dry-run", ...args, "-o", "out/new.svg"]);
    expect(dry.out).toContain("would write");
    expect(existsSync(join(d, "out/new.svg"))).toBe(false);
    const yes = await atlas(d, ["--yes", ...args, "--kind", "lines", "-o", "out/land.svg"]);
    expect(yes.code, yes.err).toBe(0);
    expect(await readFile(join(d, "out/land.svg"), "utf8")).toContain('data-atlas-control="lines"');
  });

  it("parses all options and reports bad ones as usage errors", async () => {
    const d = await copyExample();
    const json = await atlas(d, [
      "-p",
      d,
      "--json",
      "control-image",
      "archipelago",
      "--kind",
      "segments",
      "--region",
      "east",
      "--width",
      "100",
      "--colors",
      "land=#00ff00,hazard=#ff0000",
      "--background",
      "#101010",
      "--object-types",
      "path",
      "--line-width",
      "4",
      "--antialias",
      "--format",
      "svg",
    ]);
    expect(json.code, json.err).toBe(0);
    const result = JSON.parse(json.out).result;
    expect(result).toMatchObject({ kind: "segments", width: 100, background: "#101010" });
    expect(result.file).toMatch(/\.svg$/);
    expect(result.legend.map((l: { type: string }) => l.type)).toEqual(["hazard", "land", "path"]);
    const inverted = await atlas(d, ["-p", d, "--json", "control-image", "archipelago", "--invert", "--no-antialias"]);
    expect(JSON.parse(inverted.out).result.background).toBe("#ffffff");
    for (const bad of [
      ["--kind", "depth"],
      ["--fit", "fill"],
      ["--colors", "land"],
      ["--antialias", "--no-antialias"],
      ["--region", "east", "--bbox", "0,0,1,1"],
      ["--width", "0"],
    ]) {
      const r = await atlas(d, ["-p", d, "control-image", "archipelago", ...bad]);
      expect(r.code, bad.join(" ")).toBe(2);
    }
    expect((await atlas(d, ["-p", d, "control-image", "archipelago", "--area-types", "lava"])).code).toBe(3);
  });
});

describe("atlas_control_image (MCP)", () => {
  it("returns the image, stores it as resource and works read-only", async () => {
    const d = await copyExample();
    for (const readOnly of [false, true]) {
      const { server } = await createAtlasMcpServer({ root: d, readOnly });
      const [a, b] = InMemoryTransport.createLinkedPair();
      const client = new Client({ name: "test", version: "1" });
      await Promise.all([server.connect(a), client.connect(b)]);
      clients.push(client);
      const r = await client.callTool({
        name: "atlas_control_image",
        arguments: { map: "archipelago", kind: "mask", areaTypes: ["land"], width: 320, height: 180, fit: "cover" },
      });
      expect(r.isError, JSON.stringify(r.content)).not.toBe(true);
      const env = r.structuredContent as { ok: boolean; result: Record<string, unknown> };
      expect(env.ok).toBe(true);
      expect(env.result).toMatchObject({ width: 320, height: 180, fit: "cover", kind: "mask" });
      expect(env.result.svg).toBeUndefined();
      const image = (r.content as { type: string; mimeType?: string }[]).find((c) => c.type === "image");
      expect(image?.mimeType).toBe("image/png");
      const stored = (await client.readResource({ uri: env.result.resource as string })).contents[0]!;
      expect(stored.mimeType).toBe("image/png");
      const bad = await client.callTool({
        name: "atlas_control_image",
        arguments: { map: "archipelago", areaTypes: ["lava"] },
      });
      expect(bad.isError).toBe(true);
      expect((bad.structuredContent as { error: { code: string } }).error.code).toBe("ATLAS_REF_UNKNOWN");
    }
  });
});
