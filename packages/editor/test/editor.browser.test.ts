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
    expect(await text(".ae-right")).toContain("Eastport");
    expect(await text(".ae-right")).toContain("760, 250");
    expect(await page.evaluate(() => window.atlasEditor!.view()!.getSelection())).toBe("eastport");

    // Select on the map → list highlight
    const [sx, sy] = await page.evaluate(() => window.atlasEditor!.view()!.worldToScreen([180, 140]));
    const box = await page.locator(".ae-map-host").boundingBox();
    await page.mouse.click(box.x + sx, box.y + sy);
    expect(await page.getAttribute('.ae-left [data-id="northhaven"]', "aria-pressed")).toBe("true");
    expect(await text(".ae-right")).toContain("Northhaven");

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
    expect(await text(".ae-right")).toContain("Northhaven Harbor");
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
