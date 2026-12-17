import { cp, mkdtemp, readFile, readdir, rm, writeFile, mkdir } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import { afterAll, describe, expect, it } from "vitest";
import {
  isAtlasError,
  type MapDefinition,
  type ProjectDefinition,
  type ProjectState,
  type RuntimeState,
} from "atlas-kartographer";
import {
  niceGridStep,
  openProject,
  previewProject,
  previewSize,
  renderPreview,
  type AssetBytes,
} from "../src/index.js";

const example = fileURLToPath(new URL("../../../examples/neutral-archipelago/", import.meta.url));
const golden = fileURLToPath(new URL("./__golden__/", import.meta.url));

const readJson = async <T>(p: string): Promise<T> => JSON.parse(await readFile(example + p, "utf8")) as T;
async function loadState(): Promise<ProjectState> {
  const project = await readJson<ProjectDefinition>("atlas.project.json");
  return { project, maps: await Promise.all(project.maps.map((m) => readJson<MapDefinition>(m.file))) };
}
const assetCache = new Map<string, Uint8Array>();
const exampleAssets: AssetBytes = (p) => {
  if (!assetCache.has(p)) {
    const f = example + p;
    if (!existsSync(f)) return undefined;
    assetCache.set(p, new Uint8Array(readFileSync(f)));
  }
  return assetCache.get(p);
};

/** RGBA pixels of a PNG, decoded by resvg (no extra dependency). */
function pixels(png: Uint8Array, width: number, height: number): Uint8Array {
  const b64 = Buffer.from(png).toString("base64");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><image href="data:image/png;base64,${b64}" width="${width}" height="${height}"/></svg>`;
  return new Uint8Array(new Resvg(svg).render().pixels);
}

function diffRatio(a: Uint8Array, b: Uint8Array, threshold = 48): number {
  let diff = 0;
  const n = a.length / 4;
  for (let i = 0; i < n; i++) {
    let d = 0;
    for (let k = 0; k < 3; k++) d = Math.max(d, Math.abs(a[i * 4 + k]! - b[i * 4 + k]!));
    if (d > threshold) diff++;
  }
  return diff / n;
}

const code = async (p: Promise<unknown>): Promise<string | undefined> => {
  try {
    await p;
  } catch (e) {
    return isAtlasError(e) ? e.code : `non-atlas: ${String(e)}`;
  }
  return undefined;
};

const temps: string[] = [];
afterAll(async () => Promise.all(temps.map((d) => rm(d, { recursive: true, force: true }))));

describe("preview geometry", () => {
  it("derives the size from the section", () => {
    expect(previewSize({ width: 1000, height: 600 }, {})).toEqual({ width: 1024, height: 627 });
    expect(previewSize({ width: 600, height: 1000 }, {})).toEqual({ width: 627, height: 1024 });
    expect(previewSize({ width: 1000, height: 600 }, { width: 532 })).toEqual({ width: 532, height: 332 });
    expect(previewSize({ width: 1000, height: 600 }, { height: 332, padding: 0 })).toEqual({ width: 553, height: 332 });
    expect(previewSize({ width: 0, height: 0 }, { width: 100 })).toEqual({ width: 100, height: 100 });
    expect(previewSize({ width: 10, height: 1 }, { height: 8192, padding: 0 })).toEqual({ width: 8192, height: 8192 });
    expect(previewSize({ width: 1, height: 1 }, { width: 50, height: 70 })).toEqual({ width: 50, height: 70 });
    for (const bad of [0, 8193, 1.5, Number.NaN]) {
      expect(() => previewSize({ width: 1, height: 1 }, { width: bad })).toThrow(/between 1 and 8192/);
    }
  });

  it("chooses 1-2-5 grid steps", () => {
    expect(niceGridStep(1)).toBe(100);
    expect(niceGridStep(0.8)).toBe(100);
    expect(niceGridStep(0.4)).toBe(200);
    expect(niceGridStep(0.2)).toBe(500);
    expect(niceGridStep(0.15)).toBe(500);
    expect(niceGridStep(0.08)).toBe(1000);
    expect(niceGridStep(30)).toBe(2);
    expect(niceGridStep(15)).toBe(5);
    expect(niceGridStep(70)).toBe(1);
  });
});

describe("renderPreview", () => {
  it("is deterministic, self-contained and reports the projection", async () => {
    const state = await loadState();
    const a = await renderPreview(state, { map: "archipelago", format: "svg", width: 532 }, exampleAssets);
    const b = await renderPreview(state, { map: "archipelago", format: "svg", width: 532 }, exampleAssets);
    expect(a.svg).toBe(b.svg);
    expect(a).toMatchObject({ map: "archipelago", width: 532, height: 332, warnings: [], legend: [] });
    expect(a.png).toBeUndefined();
    expect(a.svg).toContain('href="data:image/svg+xml;base64,');
    expect(a.svg).toContain('href="data:image/png;base64,');
    const [m0, , , m3, m4, m5] = a.projection.worldToPixel;
    expect(a.camera.zoom).toBeCloseTo(0.5, 9);
    expect([m0 * 760 + m4, m3 * 250 + m5]).toEqual([396, 141]);
    const [n0, , , n3, n4, n5] = a.projection.pixelToWorld;
    expect([n0 * 396 + n4, n3 * 141 + n5]).toEqual([760, 250]);
  });

  it("matches the golden SVG with grid, ids, areas and diagnostics", async () => {
    const state = await loadState();
    const r = await renderPreview(
      state,
      {
        map: "archipelago",
        format: "svg",
        width: 640,
        backgrounds: false,
        areas: true,
        grid: true,
        ids: true,
        diagnostics: true,
      },
      exampleAssets,
    );
    expect(r.gridStep).toBe(200);
    await expect(r.svg).toMatchFileSnapshot("./__golden__/preview-archipelago.svg");
  });

  it("renders a PNG that matches the golden image within 0.1 %", async () => {
    const state = await loadState();
    const r = await renderPreview(state, { map: "archipelago", width: 640, grid: true }, exampleAssets);
    expect([...r.png!.slice(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const file = `${golden}preview-archipelago.png`;
    if (!existsSync(file)) {
      if (process.env.CI) throw new Error("golden PNG missing");
      await writeFile(file, r.png!);
    }
    const expected = new Uint8Array(await readFile(file));
    const actual = pixels(r.png!, r.width, r.height);
    expect(diffRatio(actual, pixels(expected, r.width, r.height), 8)).toBeLessThan(0.001);
    // Spot checks: sea colour in a corner, the eastport marker at its projected position.
    const at = (x: number, y: number) => [...actual.slice((y * r.width + x) * 4, (y * r.width + x) * 4 + 3)];
    const [m0, , , m3, m4, m5] = r.projection.worldToPixel;
    const [ex, ey] = [Math.round(m0 * 760 + m4), Math.round(m3 * 250 + m5)];
    const marker = at(ex, ey);
    const sea = at(5, r.height - 5);
    expect(marker).not.toEqual(sea);
    expect(marker[2]!).toBeGreaterThan(marker[0]!); // dark blue marker
  });

  it("shows a runtime state, numbered diagnostics and a legend", async () => {
    const state = await loadState();
    const runtime = await readJson<RuntimeState>("runtime/sample.state.json");
    const r = await renderPreview(state, { map: "archipelago", format: "svg", runtimeState: runtime }, exampleAssets);
    expect(r.svg).toContain('data-atlas-id="beacon-1"');
    expect(r.svg).not.toMatch(
      /data-atlas-kind="object"[^>]*data-atlas-id="southwatch"|data-atlas-id="southwatch"[^>]*data-atlas-kind="object"/,
    );
    const broken = structuredClone(state) as {
      maps: { objects: { id: string; geometry: { coordinates: unknown } }[] }[];
    } & ProjectState;
    broken.maps[0]!.objects.find((o) => o.id === "reef-buoy")!.geometry.coordinates = [990, 590];
    const d = await renderPreview(
      broken,
      {
        map: "archipelago",
        format: "svg",
        diagnostics: [
          {
            severity: "warning",
            code: "ATLAS_OBJECT_OUT_OF_BOUNDS",
            message: "x",
            path: "",
            map: "archipelago",
            id: "reef-buoy",
          },
          { severity: "error", code: "ATLAS_REF_UNKNOWN", message: "x", path: "", map: "archipelago", id: "eastport" },
          {
            severity: "error",
            code: "ATLAS_GEOMETRY_INVALID",
            message: "x",
            path: "",
            map: "archipelago",
            id: "eastport",
          },
          { severity: "error", code: "ATLAS_REF_UNKNOWN", message: "x", path: "", map: "harbor-town", id: "market" },
        ],
      },
      exampleAssets,
    );
    expect(d.legend).toEqual([
      { n: 1, id: "eastport", severity: "error", codes: ["ATLAS_GEOMETRY_INVALID", "ATLAS_REF_UNKNOWN"] },
      { n: 2, id: "reef-buoy", severity: "warning", codes: ["ATLAS_OBJECT_OUT_OF_BOUNDS"] },
    ]);
    expect(d.svg).toContain('class="atlas-preview-legend"');
    expect(d.svg.match(/class="atlas-preview-badge"/g)).toHaveLength(2);
  });

  it("shortens long legends", async () => {
    const state = await loadState();
    const many = structuredClone(state) as ProjectState & { maps: { objects: unknown[] }[] };
    const diagnostics = [];
    for (let i = 0; i < 22; i++) {
      many.maps[0]!.objects.push({
        id: `p${String(i).padStart(2, "0")}`,
        type: "waypoint",
        name: "P",
        geometry: { type: "Point", coordinates: [20 + i * 40, 580] },
      });
      diagnostics.push({
        severity: "warning" as const,
        code: "ATLAS_OBJECT_OUT_OF_BOUNDS" as const,
        message: "",
        path: "",
        id: `p${String(i).padStart(2, "0")}`,
      });
    }
    const r = await renderPreview(many, { map: "archipelago", format: "svg", diagnostics }, exampleAssets);
    expect(r.legend).toHaveLength(22);
    expect(r.svg).toContain("… 2 more");
  });

  it("supports sections, layers and themes and validates options", async () => {
    const state = await loadState();
    const region = await renderPreview(
      state,
      { map: "archipelago", format: "svg", view: { region: "west" }, height: 400 },
      exampleAssets,
    );
    expect(region.width).toBe(339);
    const objects = await renderPreview(
      state,
      { map: "archipelago", format: "svg", view: { objects: ["eastport", "northhaven"] }, width: 300, padding: 0 },
      exampleAssets,
    );
    expect(objects.camera.center).toEqual([470, 195]);
    const noPlaces = await renderPreview(
      state,
      { map: "archipelago", format: "svg", layers: ["areas", "paths"], grid: 250, states: { eastport: "current" } },
      exampleAssets,
    );
    expect(noPlaces.svg).not.toContain('data-atlas-id="eastport"');
    expect(noPlaces.gridStep).toBe(250);
    const bad: [object, string][] = [
      [{ map: "nope" }, "ATLAS_MAP_UNKNOWN"],
      [{ map: "archipelago", format: "gif" }, "ATLAS_ARGUMENT_INVALID"],
      [{ map: "archipelago", renderer: "gpu" }, "ATLAS_ARGUMENT_INVALID"],
      [{ map: "archipelago", grid: -5 }, "ATLAS_ARGUMENT_INVALID"],
      [{ map: "archipelago", padding: -1 }, "ATLAS_ARGUMENT_INVALID"],
      [{ map: "archipelago", width: 9000 }, "ATLAS_ARGUMENT_INVALID"],
      [{ map: "archipelago", view: { region: "nope" } }, "ATLAS_REF_UNKNOWN"],
      [{}, "ATLAS_ARGUMENT_INVALID"],
    ];
    for (const [o, c] of bad)
      expect(await code(renderPreview(state, o as never, exampleAssets)), JSON.stringify(o)).toBe(c);
  });

  it("warns about missing and WebP assets and rejects broken runtime states", async () => {
    const state = await loadState();
    const missing = await renderPreview(state, { map: "harbor-town", format: "svg" });
    expect(missing.warnings).toEqual(["asset 'assets/harbor-town.svg' is missing"]);
    const webp = structuredClone(state) as ProjectState & { maps: { regions: { background?: { asset: string } }[] }[] };
    webp.maps[1]!.regions[0]!.background!.asset = "assets/town.webp";
    const w = await renderPreview(webp, { map: "harbor-town", format: "svg" }, () => new Uint8Array([1]));
    expect(w.warnings[0]).toMatch(/WebP is not rendered/);
    expect(
      await code(
        renderPreview(state, {
          map: "archipelago",
          runtimeState: { schemaVersion: 1, kind: "atlas-runtime-state", maps: { nope: {} } },
        }),
      ),
    ).toBe("ATLAS_VALIDATION_FAILED");
    const brokenProject = structuredClone(state) as ProjectState & { maps: { objects: { type: string }[] }[] };
    brokenProject.maps[0]!.objects[0]!.type = "nope";
    const runtime = await readJson<RuntimeState>("runtime/sample.state.json");
    expect(await code(renderPreview(brokenProject, { map: "archipelago", runtimeState: runtime }))).toBe(
      "ATLAS_VALIDATION_FAILED",
    );
    const orphan = await renderPreview(state, {
      map: "archipelago",
      format: "svg",
      runtimeState: {
        schemaVersion: 1,
        kind: "atlas-runtime-state",
        maps: { archipelago: { overrides: { ghost: { visible: false } } } },
      },
    });
    expect(orphan.warnings[0]).toMatch(/^runtime state: /);
  });

  it("agrees with Chromium (optional browser renderer) within the documented tolerance", async () => {
    const state = await loadState();
    const opts = { map: "archipelago", width: 500 } as const;
    const ours = await renderPreview(state, opts, exampleAssets);
    const browser = await renderPreview(state, { ...opts, renderer: "browser" }, exampleAssets);
    const a = pixels(ours.png!, ours.width, ours.height);
    const b = pixels(browser.png!, ours.width, ours.height);
    // Differences come from anti-aliasing and the label font (bundled Inter vs. system sans-serif).
    expect(diffRatio(a, b)).toBeLessThan(0.015);
  }, 60_000);
});

describe("previewProject", () => {
  it("reads assets through the sandbox and stores the image under .atlas/previews", async () => {
    const root = await mkdtemp(join(tmpdir(), "atlas-014-"));
    temps.push(root);
    await cp(example, root, { recursive: true });
    const opened = await openProject(root, { readOnly: true });
    if (!opened.ok) throw new Error("open failed");
    const r = await previewProject(opened.project, { map: "harbor-town", width: 300 });
    expect(r.file).toMatch(/^\.atlas\/previews\/harbor-town-[0-9a-f]{12}\.png$/);
    expect(r.warnings).toEqual([]);
    expect(new Uint8Array(await readFile(join(root, r.file!)))).toEqual(r.png);
    const svg = await previewProject(opened.project, { map: "harbor-town", format: "svg" });
    expect(svg.file).toMatch(/\.svg$/);
    const unsaved = await previewProject(opened.project, { map: "harbor-town", format: "svg", save: false });
    expect(unsaved.file).toBeUndefined();
    expect((await readdir(join(root, ".atlas/previews"))).length).toBe(2);
    await rm(join(root, "assets/harbor-town.svg"));
    await mkdir(join(root, "assets/sub"), { recursive: true });
    expect((await previewProject(opened.project, { map: "harbor-town", format: "svg", save: false })).warnings).toEqual(
      ["asset 'assets/harbor-town.svg' is missing"],
    );
  });
});
