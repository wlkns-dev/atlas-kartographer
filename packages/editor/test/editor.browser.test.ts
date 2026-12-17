/**
 * The editor in Chromium (Playwright): layout, opening, selection, status,
 * saving into a directory (origin private file system behind
 * showDirectoryPicker), conflicts and bundle download/upload.
 */
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, afterEach, describe, expect, it } from "vitest";
import { serializeDocument } from "atlas-kartographer";
import { openProject } from "../../tools/src/index.js";
// @ts-expect-error untyped build script
import { bundleEditor, editorHtml } from "../scripts/build.mjs";

const require = createRequire(import.meta.url);
const example = fileURLToPath(new URL("../../../examples/neutral-archipelago", import.meta.url));

/* eslint-disable @typescript-eslint/no-explicit-any */
let browser: any;
let page: any;
let server: Server;
let url: string;
let cliBundle: string;

beforeAll(async () => {
  const { js, css } = await bundleEditor({ minify: false });
  const html = editorHtml({ js, css });
  server = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(html);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
  browser = await require("playwright").chromium.launch();
  // Reference: the CLI/tools export of the example with embedded assets.
  const d = await mkdtemp(join(tmpdir(), "atlas-017e-"));
  await cp(example, d, { recursive: true });
  const opened = await openProject(d);
  if (!opened.ok) throw new Error("example");
  await opened.project.exportBundle({ file: "exports/cli.bundle.json", embedAssets: true });
  cliBundle = await readFile(join(d, "exports", "cli.bundle.json"), "utf8");
  await rm(d, { recursive: true, force: true });
}, 60_000);
afterAll(async () => {
  await browser?.close();
  await new Promise((r) => server?.close(r));
});

beforeEach(async () => {
  const context = await browser.newContext({ viewport: { width: 1400, height: 860 }, acceptDownloads: true });
  page = await context.newPage();
  page.errors = [] as string[];
  page.on("pageerror", (e: Error) => page.errors.push(String(e)));
  // Directory access backed by the origin private file system (a real FileSystemDirectoryHandle).
  await page.addInitScript(() => {
    (window as any).showDirectoryPicker = async () => {
      const root = await navigator.storage.getDirectory();
      return root.getDirectoryHandle((window as any).__pickDir ?? "project", { create: true });
    };
  });
  await page.goto(url);
});
afterEach(async () => {
  expect(page.errors).toEqual([]);
  await page.context().close();
});

const click = (selector: string) => page.click(selector);
const text = (selector: string) => page.textContent(selector);
const opfsText = (path: string, dir = "project") =>
  page.evaluate(
    async ({ path, dir }: { path: string; dir: string }) => {
      let d: FileSystemDirectoryHandle = await (await navigator.storage.getDirectory()).getDirectoryHandle(dir);
      const parts = path.split("/");
      for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p);
      return (await (await d.getFileHandle(parts[parts.length - 1]!)).getFile()).text();
    },
    { path, dir },
  );
const opfsWrite = (path: string, content: string, dir = "project") =>
  page.evaluate(
    async ({ path, content, dir }: { path: string; content: string; dir: string }) => {
      let d: FileSystemDirectoryHandle = await (
        await navigator.storage.getDirectory()
      ).getDirectoryHandle(dir, {
        create: true,
      });
      const parts = path.split("/");
      for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
      const w = await (await d.getFileHandle(parts[parts.length - 1]!, { create: true })).createWritable();
      await w.write(content);
      await w.close();
    },
    { path, content, dir },
  );
const dialogButton = (value: string) => page.click(`dialog[open] button[data-value="${value}"]`);

async function openExample() {
  await click('[data-action="welcome-example"]');
  await page.waitForSelector(".ae-map-host svg");
}

describe("editor layout", { timeout: 30_000 }, () => {
  it("shows the welcome screen and the five areas of the layout", async () => {
    expect(await page.title()).toBe("Atlas Editor");
    for (const sel of [".ae-toolbar", ".ae-left", ".ae-map", ".ae-right", ".ae-status"])
      expect(await page.isVisible(sel), sel).toBe(true);
    expect(await page.isVisible(".ae-welcome")).toBe(true);
    expect(await page.isDisabled('[data-action="save"]')).toBe(true);
    expect(await page.isDisabled('[data-tool="marker"]')).toBe(true);
    expect(await page.getAttribute('[data-tool="select"]', "aria-pressed")).toBe("true");
  });

  it("opens the example: lists, map, status and properties", async () => {
    await openExample();
    expect(await page.isVisible(".ae-welcome")).toBe(false);
    expect(await page.title()).toBe("Neutral Archipelago – Atlas Editor");
    expect(
      await page.$$eval(".ae-left [data-map]", (els: Element[]) => els.map((e) => e.getAttribute("data-map"))),
    ).toEqual(["archipelago", "harbor-town"]);
    expect(await page.$$eval(".ae-left .ae-section", (els: Element[]) => els.length)).toBe(5);
    expect(await text(".ae-validation")).toContain("keine Befunde");
    expect(await text(".ae-source")).toBe("noch nicht gespeichert");
    expect(await page.isVisible(".ae-dirty")).toBe(true);

    // Select from the list → properties and map selection
    await click('.ae-left [data-id="eastport"]');
    expect(await page.inputValue('.ae-right [data-field="name"]')).toBe("Eastport");
    expect(await page.inputValue('.ae-right [data-field="x"]')).toBe("760");
    expect(await page.evaluate(() => window.atlasEditor!.view()!.getSelection())).toBe("eastport");

    // Select on the map → list highlight
    const [sx, sy] = await page.evaluate(() => window.atlasEditor!.view()!.worldToScreen([180, 140]));
    const box = await page.locator(".ae-map-host").boundingBox();
    await page.mouse.click(box.x + sx, box.y + sy);
    expect(await page.getAttribute('.ae-left [data-id="northhaven"]', "aria-pressed")).toBe("true");
    expect(await page.inputValue('.ae-right [data-field="name"]')).toBe("Northhaven");

    // Coordinates under the pointer
    await page.mouse.move(box.x + sx, box.y + sy);
    const [x, y] = (await text(".ae-coords")).split(",").map(Number);
    expect(Math.abs(x - 180)).toBeLessThan(1);
    expect(Math.abs(y - 140)).toBeLessThan(1);

    // Zoom buttons and status
    const before = await text(".ae-zoom");
    await click('[data-action="zoom-in"]');
    expect(await text(".ae-zoom")).not.toBe(before);
    await click('[data-action="fit"]');
    expect(await text(".ae-zoom")).toBe(before);

    // Regions fit the view; other map
    await click('.ae-left [data-id="east"]');
    expect(await text(".ae-right")).toContain("assets/archipelago-east.svg");
    await click('.ae-left [data-map="harbor-town"]');
    expect(await page.evaluate(() => window.atlasEditor!.store.map)).toBe("harbor-town");
    expect(await page.inputValue('.ae-right [data-field="name"]')).toBe("Northhaven Harbor");
  });

  it("creates a new project", async () => {
    await click('[data-action="welcome-new"]');
    await page.fill('dialog[open] input[name="name"]', "Küste Süd");
    expect(await page.inputValue('dialog[open] input[name="id"]')).toBe("kuste-sud");
    await page.fill('dialog[open] input[name="width"]', "1200");
    await click('dialog[open] button[type="submit"]');
    await page.waitForSelector(".ae-map-host svg");
    const state = await page.evaluate(() => window.atlasEditor!.store.state);
    expect(state.project).toMatchObject({ id: "kuste-sud", name: "Küste Süd" });
    expect(state.maps[0].bounds).toEqual({ x: 0, y: 0, width: 1200, height: 1000 });
    // Cancelling the dialog changes nothing (dirty project → discard question first).
    await click('[data-action="new"]');
    await dialogButton("discard");
    await click('dialog[open] button[type="button"]');
    expect(await page.evaluate(() => window.atlasEditor!.store.state!.project.id)).toBe("kuste-sud");
  });
});

describe("editor files", { timeout: 30_000 }, () => {
  it("saves into a directory, writes only changed files and detects conflicts", async () => {
    await openExample();
    // Example has no place yet: Save asks for a directory and writes everything.
    await click('[data-action="save"]');
    await page.waitForFunction(() => window.atlasEditor!.store.project?.source?.kind === "directory");
    expect(await text(".ae-source")).toBe("Ordner „project“");
    expect(await page.isVisible(".ae-dirty")).toBe(false);
    const project = JSON.parse(await opfsText("atlas.project.json"));
    expect(project.id).toBe("neutral-archipelago");
    expect(await opfsText("assets/archipelago-east.svg")).toContain("<svg");

    // One change → one file
    await page.evaluate(() =>
      window.atlasEditor!.store.apply([{ op: "map.update", map: "archipelago", set: { name: "Isles" } }]),
    );
    expect(await page.isVisible(".ae-dirty")).toBe(true);
    await page.keyboard.press("Control+s");
    await page.waitForFunction(() => !document.querySelector(".ae-dirty:not([hidden])"));
    expect(await text(".ae-notice")).toBe("1 Datei(en) gespeichert");
    const state = await page.evaluate(() => window.atlasEditor!.store.state);
    expect(await opfsText("maps/archipelago.map.json")).toBe(serializeDocument("map", state.maps[0]));

    // Changed on disk meanwhile → conflict dialog → overwrite
    await opfsWrite("maps/archipelago.map.json", "{}");
    await page.evaluate(() =>
      window.atlasEditor!.store.apply([{ op: "map.update", map: "archipelago", set: { name: "Isles 2" } }]),
    );
    await click('[data-action="save"]');
    await page.waitForSelector("dialog[open]");
    expect(await text("dialog[open]")).toContain("maps/archipelago.map.json");
    await dialogButton("overwrite");
    await page.waitForFunction(() => !document.querySelector(".ae-dirty:not([hidden])"));
    expect(JSON.parse(await opfsText("maps/archipelago.map.json")).name).toBe("Isles 2");

    // Re-open the directory: same state, nothing unsaved
    await page.evaluate(() => (document.querySelector(".ae-notice")!.textContent = ""));
    await click('[data-action="open"]');
    await page.waitForFunction(() => document.querySelector(".ae-notice")!.textContent === "„project“ geöffnet");
    expect(await page.evaluate(() => window.atlasEditor!.store.state!.maps[0]!.name)).toBe("Isles 2");
    expect(await page.evaluate(() => window.atlasEditor!.store.dirty)).toBe(false);

    // Conflict → reload instead
    await opfsWrite(
      "maps/archipelago.map.json",
      (await opfsText("maps/archipelago.map.json")).replace('"Isles 2"', '"From disk"'),
    );
    await page.evaluate(() =>
      window.atlasEditor!.store.apply([{ op: "map.update", map: "archipelago", set: { name: "Mine" } }]),
    );
    await click('[data-action="save"]');
    await dialogButton("reload");
    await page.waitForFunction(() => window.atlasEditor!.store.state?.maps[0]?.name === "From disk");
  });

  it("asks before replacing unsaved work and before writing into a non-empty directory", async () => {
    await openExample();
    await page.evaluate(() => ((window as any).__pickDir = "full"));
    await opfsWrite("readme.txt", "hello", "full");
    await click('[data-action="save-as"]');
    await page.waitForSelector("dialog[open]");
    expect(await text("dialog[open]")).toContain("nicht leer");
    await dialogButton("cancel");
    expect(await page.evaluate(() => window.atlasEditor!.store.project!.source)).toBeNull();
    await click('[data-action="save-as"]');
    await dialogButton("save");
    await page.waitForFunction(() => window.atlasEditor!.store.project?.source?.kind === "directory");
    expect(await opfsText("readme.txt", "full")).toBe("hello");

    await page.evaluate(() =>
      window.atlasEditor!.store.apply([{ op: "map.update", map: "archipelago", set: { name: "Unsaved" } }]),
    );
    await click('[data-action="example"]');
    await page.waitForSelector("dialog[open]");
    await dialogButton("cancel");
    expect(await page.evaluate(() => window.atlasEditor!.store.state!.maps[0]!.name)).toBe("Unsaved");
    await click('[data-action="example"]');
    await dialogButton("discard");
    await page.waitForFunction(() => window.atlasEditor!.store.state!.maps[0]!.name === "Archipelago");

    // An empty directory is not a project.
    await page.evaluate(() => ((window as any).__pickDir = "empty"));
    await click('[data-action="open"]');
    await dialogButton("discard");
    await page.waitForSelector("dialog[open] .ae-diag-list");
    expect(await text("dialog[open]")).toContain("ATLAS_ARGUMENT_INVALID");
    await dialogButton("ok");
  });

  it("downloads bundles byte-identical to the CLI export and opens them again", async () => {
    await openExample();
    const [download] = await Promise.all([page.waitForEvent("download"), click('[data-action="download"]')]);
    expect(download.suggestedFilename()).toBe("neutral-archipelago.bundle.json");
    const content = await readFile(await download.path(), "utf8");
    expect(content).toBe(cliBundle);

    await page.evaluate(() =>
      window.atlasEditor!.store.apply([{ op: "map.update", map: "archipelago", set: { name: "Changed" } }]),
    );
    const [chooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      click('[data-action="open-bundle"]').then(() => dialogButton("discard")),
    ]);
    await chooser.setFiles({
      name: "neutral-archipelago.bundle.json",
      mimeType: "application/json",
      buffer: Buffer.from(content),
    });
    await page.waitForFunction(() => window.atlasEditor!.store.project?.source?.kind === "bundle");
    expect(await text(".ae-source")).toContain("Bundle");
    expect(await page.evaluate(() => window.atlasEditor!.store.state!.maps[0]!.name)).toBe("Archipelago");
    // Background images of the bundle are shown (object URLs).
    expect(await page.$$eval(".ae-map-host svg image", (els: Element[]) => els.length)).toBeGreaterThan(0);

    const [bad] = await Promise.all([page.waitForEvent("filechooser"), click('[data-action="open-bundle"]')]);
    await bad.setFiles({ name: "broken.json", mimeType: "application/json", buffer: Buffer.from("{ nope") });
    await page.waitForSelector("dialog[open] .ae-diag-list");
    await dialogButton("ok");
  });

  it("shows validation findings in the status bar and the lists", async () => {
    await openExample();
    await page.evaluate(() =>
      window.atlasEditor!.store.apply([
        {
          op: "object.update",
          map: "archipelago",
          id: "eastport",
          set: { geometry: { type: "Point", coordinates: [5000, 250] } },
        },
      ]),
    );
    expect(await text(".ae-validation")).toBe("1 Warnung");
    expect(await page.isVisible('.ae-left [data-id="eastport"] .ae-flag.ae-warning')).toBe(true);
    await click('.ae-left [data-id="eastport"]');
    expect(await text(".ae-right")).toContain("ATLAS_OBJECT_OUT_OF_BOUNDS");
    await click(".ae-validation");
    expect(await text("dialog[open]")).toContain("ATLAS_OBJECT_OUT_OF_BOUNDS");
    await dialogButton("ok");
  });
});

// ---- ATLAS-018: tools

const ed = <T>(fn: string): Promise<T> => page.evaluate(`(() => { const e = window.atlasEditor; return ${fn}; })()`);
async function screen(world: [number, number]): Promise<[number, number]> {
  const [sx, sy] = await page.evaluate((w: [number, number]) => window.atlasEditor!.view()!.worldToScreen(w), world);
  const box = await page.locator(".ae-map-host").boundingBox();
  return [box.x + sx, box.y + sy];
}
async function clickWorld(world: [number, number], options: Record<string, unknown> = {}) {
  const [x, y] = await screen(world);
  await page.mouse.click(x, y, options);
}
async function dragWorld(from: [number, number], to: [number, number]) {
  const [x0, y0] = await screen(from);
  const [x1, y1] = await screen(to);
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(x1, y1, { steps: 6 });
  await page.mouse.up();
}
const object = (id: string) => ed<any>(`e.store.state.maps[0].objects.find((o) => o.id === ${JSON.stringify(id)})`);
const area = (id: string) => ed<any>(`e.store.state.maps[0].areas.find((a) => a.id === ${JSON.stringify(id)})`);
const near = (a: readonly number[], b: readonly number[]) =>
  expect(Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!)).toBeLessThan(1.5);

describe("editor tools", { timeout: 30_000 }, () => {
  it("draws markers, lines and areas; undo and redo", async () => {
    await openExample();
    expect(await page.isDisabled('[data-action="undo"]')).toBe(true);
    await click('[data-tool="marker"]');
    expect(await page.isVisible(".ae-tool-type")).toBe(true);
    await page.selectOption(".ae-tool-type", "waypoint");
    await clickWorld([300, 300]);
    const markerId = await ed<string>("e.store.selection");
    const marker = await object(markerId);
    expect(marker).toMatchObject({ type: "waypoint", layer: "places", region: "west" });
    near(marker.geometry.coordinates, [300, 300]);
    expect(await page.inputValue('.ae-right [data-field="name"]')).toBe("Waypoint 2");

    // Clicks outside the map bounds create nothing.
    const count = await ed<number>("e.store.state.maps[0].objects.length");
    await clickWorld([500, -40]);
    expect(await text(".ae-notice")).toContain("Außerhalb");
    expect(await ed<number>("e.store.state.maps[0].objects.length")).toBe(count);

    // Line: clicks, Enter finishes
    await page.keyboard.press("l");
    expect(await page.getAttribute('[data-tool="line"]', "aria-pressed")).toBe("true");
    await clickWorld([100, 500]);
    await clickWorld([200, 520]);
    expect(await page.$$eval(".ae-overlay .ae-draft-point", (els: Element[]) => els.length)).toBe(2);
    await clickWorld([300, 480]);
    await page.keyboard.press("Enter");
    const lineId = await ed<string>("e.store.selection");
    expect((await object(lineId)).geometry.coordinates).toHaveLength(3);
    expect((await object(lineId)).type).toBe("path");

    // Escape drops a drawing
    await clickWorld([400, 500]);
    await page.keyboard.press("Escape");
    expect(await ed<number>("e.tools.draft.length")).toBe(0);

    // Area: double click finishes, clicking the first point too
    await click('[data-tool="area"]');
    await clickWorld([400, 400]);
    await clickWorld([480, 400]);
    await clickWorld([480, 460], { clickCount: 1 });
    await page.mouse.dblclick(...(await screen([440, 480])));
    const areaId = await ed<string>("e.store.selection");
    expect((await area(areaId)).geometry.coordinates[0]).toHaveLength(5);
    await clickWorld([600, 450]);
    await clickWorld([650, 450]);
    await clickWorld([650, 500]);
    await clickWorld([600, 450]);
    const second = await ed<string>("e.store.selection");
    expect(second).not.toBe(areaId);
    expect((await area(second)).geometry.coordinates[0]).toHaveLength(4);

    // Undo/redo: button, Ctrl+Z, Ctrl+Y
    expect(await page.getAttribute('[data-action="undo"]', "title")).toContain("angelegt");
    await click('[data-action="undo"]');
    expect(await area(second)).toBeUndefined();
    expect(await text(".ae-notice")).toContain("Rückgängig");
    await page.keyboard.press("Control+z");
    expect(await area(areaId)).toBeUndefined();
    await page.keyboard.press("Control+y");
    expect(await area(areaId)).toBeDefined();
    await page.keyboard.press("Control+Shift+z");
    expect(await area(second)).toBeDefined();
    expect(await page.isDisabled('[data-action="redo"]')).toBe(true);
  });

  it("moves objects, edits vertices and deletes", async () => {
    await openExample();
    await page.keyboard.press("m");
    await dragWorld([760, 250], [700, 300]);
    expect(await ed<string>("e.store.selection")).toBe("eastport");
    near((await object("eastport")).geometry.coordinates, [700, 300]);
    expect(await ed<string>("e.store.undoLabel")).toContain("verschoben");
    // Dragging empty water pans instead.
    await click('[data-action="zoom-in"]');
    const camera = await ed<any>("e.view().getCamera()");
    await dragWorld([500, 560], [450, 560]);
    expect(await ed<any>("e.view().getCamera()")).not.toEqual(camera);
    await click('[data-action="fit"]');

    // Vertex handles of the selected area (select tool)
    await page.keyboard.press("v");
    await click('.ae-left [data-id="reef"]');
    const before = (await area("reef")).geometry.coordinates[0];
    const handles = await page.$$eval(".ae-overlay .ae-handle:not(.ae-mid)", (els: Element[]) => els.length);
    expect(handles).toBe(before.length - 1);
    await dragWorld(before[0], [before[0][0] - 20, before[0][1] - 20]);
    const moved = (await area("reef")).geometry.coordinates[0];
    near(moved[0], [before[0][0] - 20, before[0][1] - 20]);
    expect(moved[moved.length - 1]).toEqual(moved[0]); // ring stays closed
    // Midpoint handle inserts a vertex
    const mid = [(moved[0][0] + moved[1][0]) / 2, (moved[0][1] + moved[1][1]) / 2] as [number, number];
    await dragWorld(mid, [mid[0], mid[1] - 15]);
    expect((await area("reef")).geometry.coordinates[0]).toHaveLength(moved.length + 1);
    // Double click on a vertex removes it
    await page.mouse.dblclick(...(await screen(mid.map((v, i) => (i === 1 ? v - 15 : v)) as [number, number])));
    expect((await area("reef")).geometry.coordinates[0]).toHaveLength(moved.length);

    // Delete key and delete button
    await page.keyboard.press("Delete");
    expect(await area("reef")).toBeUndefined();
    await click('.ae-left [data-id="southwatch"]');
    await click('[data-action="delete"]');
    expect(await object("southwatch")).toBeUndefined();
    expect(await page.isDisabled('[data-action="delete"]')).toBe(true);
    await page.keyboard.press("Control+z");
    expect(await object("southwatch")).toBeDefined();
  });

  it("edits properties, coordinates and metadata", async () => {
    await openExample();
    await click('.ae-left [data-id="eastport"]');
    await page.fill('.ae-right [data-field="name"]', "Ostport");
    await page.press('.ae-right [data-field="name"]', "Tab");
    expect((await object("eastport")).name).toBe("Ostport");
    // focus moved on to the next field and stays there after re-rendering
    expect(await page.evaluate(() => (document.activeElement as HTMLElement).dataset.field)).toBe("type");
    expect(await text('.ae-left [data-id="eastport"]')).toContain("Ostport");
    await page.selectOption('.ae-right [data-field="type"]', "waypoint");
    await page.selectOption('.ae-right [data-field="layer"]', "");
    await page.selectOption('.ae-right [data-field="region"]', "west");
    await page.fill('.ae-right [data-field="label"]', "OP");
    await page.press('.ae-right [data-field="label"]', "Enter");
    await page.uncheck('.ae-right [data-field="visible"]');
    await page.fill('.ae-right [data-field="x"]', "750.5");
    await page.press('.ae-right [data-field="x"]', "Enter");
    const o = await object("eastport");
    expect(o).toMatchObject({ type: "waypoint", region: "west", label: "OP", visible: false });
    expect(o.layer).toBeUndefined();
    expect(o.geometry.coordinates).toEqual([750.5, 250]);
    // Empty name is refused, invalid metadata reported
    await page.fill('.ae-right [data-field="name"]', "");
    await page.press('.ae-right [data-field="name"]', "Enter");
    expect((await object("eastport")).name).toBe("Ostport");
    await page.fill('.ae-right [data-field="metadata"]', "{ nope");
    await page.click(".ae-right .ae-panel-title");
    expect(await text(".ae-notice")).toContain("JSON");
    await page.fill('.ae-right [data-field="metadata"]', '{"population": 900}');
    await page.click(".ae-right .ae-panel-title");
    expect((await object("eastport")).metadata).toEqual({ population: 900 });

    // Lines and areas: coordinate text
    await click('.ae-left [data-id="reef"]');
    await page.fill('.ae-right [data-field="points"]', "100, 100\n200, 100\n150, 180");
    await page.click(".ae-right .ae-panel-title");
    expect((await area("reef")).geometry.coordinates[0]).toEqual([
      [100, 100],
      [200, 100],
      [150, 180],
      [100, 100],
    ]);
    await page.fill('.ae-right [data-field="points"]', "100, 100");
    await page.click(".ae-right .ae-panel-title");
    expect(await text(".ae-notice")).toContain("Koordinaten ungültig");

    // Map properties without a selection
    await page.keyboard.press("Escape");
    expect(await ed<string | null>("e.store.selection")).toBeNull();
    await page.fill('.ae-right [data-field="bounds-width"]', "1100");
    await page.press('.ae-right [data-field="bounds-width"]', "Enter");
    expect(await ed<any>("e.store.state.maps[0].bounds")).toEqual({ x: 0, y: 0, width: 1100, height: 600 });
  });

  it("manages layers, regions and maps; searches", async () => {
    await openExample();
    const layers = () =>
      page.$$eval(".ae-left [data-layer]", (els: Element[]) => els.map((e) => e.getAttribute("data-layer")));
    expect(await layers()).toEqual(["places", "paths", "areas"]);
    await click('[data-action="add-layer"]');
    expect(await layers()).toEqual(["ebene-4", "places", "paths", "areas"]);
    expect(await page.getAttribute('[data-layer="ebene-4"]', "class")).toContain("ae-selected");
    // New markers go to the active layer
    await page.keyboard.press("p");
    await clickWorld([300, 300]);
    expect((await object(await ed<string>("e.store.selection"))).layer).toBe("ebene-4");
    await click('[data-layer="ebene-4"] [data-action="layer-down"]');
    expect(await layers()).toEqual(["places", "ebene-4", "paths", "areas"]);
    await click('[data-layer="ebene-4"] [data-action="layer-rename"]');
    await page.fill('dialog[open] input[name="name"]', "Notizen");
    await click('dialog[open] button[type="submit"]');
    await page.waitForFunction(() =>
      document.querySelector('[data-layer="ebene-4"]')?.textContent?.includes("Notizen"),
    );
    await click('[data-layer="paths"] [data-action="layer-visible"]');
    expect(await text('[data-layer="paths"]')).toContain("verborgen");
    expect(await ed<any>('e.store.state.maps[0].layers.find((l) => l.id === "paths").visible')).toBe(false);
    // Removing a layer that is in use fails with a notice
    await click('[data-layer="places"] [data-action="layer-remove"]');
    expect(await text(".ae-notice")).toContain("Nicht möglich");

    // Region with extended bounds, background image, saved with the project
    await click('[data-action="add-region"]');
    await page.fill('dialog[open] input[name="name"]', "Ferne Inseln");
    await page.fill('dialog[open] input[name="x"]', "1000");
    await page.fill('dialog[open] input[name="width"]', "300");
    await click('dialog[open] button[type="submit"]');
    await page.waitForFunction(() => window.atlasEditor!.store.selection === "ferne-inseln");
    expect(await ed<number>("e.store.state.maps[0].bounds.width")).toBe(1300);
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="120"><rect width="60" height="120"/></svg>';
    const images = await page.$$eval(".ae-map-host svg image", (els: Element[]) => els.length);
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), click('[data-action="import-image"]')]);
    await chooser.setFiles({ name: "Ferne Inseln.svg", mimeType: "image/svg+xml", buffer: Buffer.from(svg) });
    await page.waitForFunction(
      () => !!window.atlasEditor!.store.state!.maps[0]!.regions.find((r) => r.background && r.id === "ferne-inseln"),
    );
    expect(
      await ed<any>('e.store.state.maps[0].regions.find((r) => r.id === "ferne-inseln").background'),
    ).toMatchObject({
      asset: "assets/ferne-inseln.svg",
      width: 60,
      height: 120,
    });
    expect(await page.$$eval(".ae-map-host svg image", (els: Element[]) => els.length)).toBe(images + 1);
    await page.evaluate(() => ((window as any).__pickDir = "tools"));
    await click('[data-action="save"]');
    await page.waitForFunction(() => window.atlasEditor!.store.project?.source?.kind === "directory");
    expect(await opfsText("assets/ferne-inseln.svg", "tools")).toBe(svg);
    expect(await opfsText("maps/archipelago.map.json", "tools")).toContain("Notizen");

    // New map
    await click('[data-action="add-map"]');
    await page.fill('dialog[open] input[name="name"]', "Höhle");
    await click('dialog[open] button[type="submit"]');
    await page.waitForFunction(() => window.atlasEditor!.store.map === "hohle");

    // Search and type filter
    await click('.ae-left [data-map="archipelago"]');
    await page.fill(".ae-search", "port");
    expect(
      await page.$$eval(".ae-left .ae-section:nth-of-type(4) [data-id]", (els: Element[]) =>
        els.map((e) => e.getAttribute("data-id")),
      ),
    ).toEqual(["eastport", "route-north-east"]);
    expect(await page.isVisible(".ae-search")).toBe(true);
    await page.fill(".ae-search", "");
    await page.selectOption(".ae-filter-type", "hazard");
    expect(
      await page.$$eval(".ae-left [data-id]", (els: Element[]) => els.map((e) => e.getAttribute("data-id"))),
    ).toEqual(["east", "west", "ferne-inseln", "reef", "storm-belt"]);
  });
});

// ---- ATLAS-019: test mode and validation list

describe("editor test mode", { timeout: 30_000 }, () => {
  it("places test objects in an isolated overlay and checks positions", async () => {
    await openExample();
    const revision = await ed<string>("e.store.revision");
    await click('[data-action="test-mode"]');
    expect(await page.getAttribute('[data-action="test-mode"]', "aria-pressed")).toBe("true");
    expect(await text(".ae-right")).toContain("gelangen nicht in die Kartendefinition");
    expect(await page.isDisabled('[data-tool="marker"]')).toBe(true);
    expect(await page.isDisabled('[data-tool="move"]')).toBe(false);
    expect(await page.$$eval(".ae-left .ae-add", (els: Element[]) => els.length)).toBe(0);

    // Conditions and random positions
    await page.check('[data-condition="notInAreaTypes"] input[value="land"]');
    await page.fill('[data-field="min-distance"]', "50");
    await page.press('[data-field="min-distance"]', "Tab");
    expect(await page.$$eval(".ae-overlay .ae-cond-exclude", (els: Element[]) => els.length)).toBe(3);
    expect(await page.$$eval(".ae-overlay .ae-cond-distance", (els: Element[]) => els.length)).toBe(4);
    await page.fill('[data-field="count"]', "6");
    await page.selectOption('[data-field="test-type"]', "waypoint");
    await click('[data-action="test-generate"]');
    expect(await text(".ae-test-result")).toContain("6 von 6 platziert");
    const ids = await ed<string[]>('e.test().testObjects("archipelago").map((o) => o.id)');
    expect(ids).toHaveLength(6);
    expect(await page.$$eval(".ae-test-objects [data-test-id]", (els: Element[]) => els.length)).toBe(6);
    expect(await page.$$eval(".ae-left [data-id]", (els: Element[]) => els.length)).toBeGreaterThan(10);
    expect(await ed<number>("e.store.state.maps[0].objects.length")).toBe(5);
    // Impossible conditions are explained
    await page.check('[data-condition="inAreaTypes"] input[value="land"]');
    await click('[data-action="test-generate"]');
    expect(await text(".ae-test-result")).toContain("Abgewiesen durch");
    await page.uncheck('[data-condition="inAreaTypes"] input[value="land"]');

    // Probe: a click on free water inside an island → violates "not in land"
    await clickWorld([790, 300]);
    expect(await text(".ae-test-probe")).toContain("verletzt");
    expect(await page.isVisible('.ae-test-probe [data-constraint="notInAreaTypes"].ae-error')).toBe(true);
    expect(await page.isVisible(".ae-overlay .ae-probe.ae-error")).toBe(true);
    await page.uncheck('[data-condition="notInAreaTypes"] input[value="land"]');
    await page.fill('[data-field="min-distance"]', "0");
    await page.press('[data-field="min-distance"]', "Tab");
    expect(await text(".ae-test-probe")).toContain("erfüllt");
    await click(".ae-right .ae-panel-title"); // leave the form field: Esc in a field does not reach the map
    await page.keyboard.press("Escape");
    expect(await page.isVisible(".ae-overlay .ae-probe")).toBe(false);
    await page.uncheck('[data-field="show-conditions"]');

    // Move a test object; static objects stay
    await click('[data-tool="move"]');
    const first = await ed<any>(`e.test().map("archipelago").objects.get(${JSON.stringify(ids[0])})`);
    const to: [number, number] = [first.geometry.coordinates[0] + 30, first.geometry.coordinates[1] + 20];
    await dragWorld(first.geometry.coordinates, to);
    near(
      (await ed<any>(`e.test().map("archipelago").objects.get(${JSON.stringify(ids[0])})`)).geometry.coordinates,
      to,
    );
    await dragWorld([180, 140], [250, 250]);
    expect(await text(".ae-notice")).toContain("nicht verschieben");
    expect((await object("northhaven")).geometry.coordinates).toEqual([180, 140]);

    // Visibility, remove, delete key; definitions locked
    await click(`.ae-test-objects [data-test-id="${ids[1]}"]`);
    await click('[data-action="test-visible"]');
    expect(await ed<boolean>(`e.test().map("archipelago").objects.get(${JSON.stringify(ids[1])}).visible`)).toBe(false);
    await click('[data-action="test-remove"]');
    await click(`.ae-test-objects [data-test-id="${ids[2]}"]`);
    await page.keyboard.press("Delete");
    expect(await ed<number>('e.test().testObjects("archipelago").length')).toBe(4);
    await click('.ae-left [data-id="eastport"]');
    expect(await text(".ae-test-selection")).toContain("statisch");
    await click('[data-action="test-visible"]');
    expect(await ed<boolean>('e.test().map("archipelago").objects.get("eastport").visible')).toBe(false);
    await page.keyboard.press("Delete");
    expect(await ed<any>('e.test().map("archipelago").objects.get("eastport")')).toBeDefined();
    await click('[data-layer="paths"] [data-action="layer-visible"]');
    expect(await ed<any>('e.test().map("archipelago").layers.list().find((l) => l.id === "paths").visible')).toBe(
      false,
    );
    await page.keyboard.press("Control+z");
    expect(await text(".ae-notice")).toContain("gesperrt");

    // Saving writes the definitions only
    await page.evaluate(() => ((window as any).__pickDir = "testmode"));
    await click('[data-action="save"]');
    await page.waitForFunction(() => window.atlasEditor!.store.project?.source?.kind === "directory");
    const saved = await opfsText("maps/archipelago.map.json", "testmode");
    expect(saved).not.toContain("Test 1");
    expect(saved).toContain('"eastport"');
    expect(saved).not.toContain('"visible": false');
    expect(await ed<number>('e.test().testObjects("archipelago").length')).toBe(4);

    // Reset and leave (key T)
    await click('[data-action="test-reset"]');
    expect(await ed<number>('e.test().testObjects("archipelago").length')).toBe(0);
    await click('[data-action="test-generate"]');
    await page.keyboard.press("t");
    expect(await ed<any>("e.test()")).toBeNull();
    expect(await ed<string>("e.store.revision")).toBe(revision);
    expect(await ed<boolean>("e.store.dirty")).toBe(false);
    expect(await page.$$eval(".ae-left [data-id]", (els: Element[]) => els.length)).toBe(5 + 2 + 5); // objects, regions, areas of the definition
    expect(await page.isDisabled('[data-tool="marker"]')).toBe(false);
    expect(await page.isVisible('.ae-right [data-field="name"]')).toBe(true);
    // Test mode again: a fresh overlay
    await page.keyboard.press("t");
    expect(await ed<number>('e.test().testObjects("archipelago").length')).toBe(0);
    await click('[data-action="test-exit"]');
    expect(await ed<any>("e.test()")).toBeNull();
  });

  it("lists findings and jumps to them", async () => {
    await openExample();
    await page.evaluate(() =>
      window.atlasEditor!.store.apply([
        {
          op: "object.update",
          map: "archipelago",
          id: "eastport",
          set: { geometry: { type: "Point", coordinates: [5000, 250] } },
        },
        { op: "map.update", map: "harbor-town", set: { bounds: { x: 0, y: 0, width: 10, height: 10 } } },
      ]),
    );
    await click(".ae-validation");
    const jumps = await page.$$eval("dialog[open] [data-jump]", (els: Element[]) =>
      els.map((e) => e.getAttribute("data-jump")),
    );
    expect(jumps).toContain("archipelago/eastport");
    const other = jumps.find((j: string) => j.startsWith("harbor-town/"))!;
    expect(other).toBeDefined();
    await click(`dialog[open] [data-jump="${other}"]`);
    await page.waitForFunction(() => window.atlasEditor!.store.map === "harbor-town");
    expect(await ed<string>("e.store.selection")).toBe(other.split("/")[1]);
    await click(".ae-validation");
    await click('dialog[open] [data-jump="archipelago/eastport"]');
    await page.waitForFunction(() => window.atlasEditor!.store.selection === "eastport");
    expect(await ed<string>("e.store.map")).toBe("archipelago");
    expect(await page.inputValue('.ae-right [data-field="name"]')).toBe("Eastport");
    await click(".ae-validation");
    await dialogButton("ok");
    expect(await ed<string>("e.store.selection")).toBe("eastport");
  });
});
