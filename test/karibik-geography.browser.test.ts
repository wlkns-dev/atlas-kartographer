/**
 * @module test/karibik-geography.browser
 * @version 0.1.0
 * Real file:// acceptance: offline boot, selection, zoom/pan, regional fit,
 * layers, coordinate readout and narrow-screen layout. Runtime self-test checked.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import type { MapView } from "atlas-kartographer/renderer";
type PreviewWindow = Window & {
  karibikPreview: { view: MapView; selfTest(): { ok: boolean; landPolygons: number; references: number } };
};
let browser: Browser;
let page: Page;
const errors: string[] = [];
const requests: string[] = [];
beforeAll(async () => {
  browser = await chromium.launch();
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => requests.push(r.url()));
  await page.goto(new URL("../examples/karibik-geografisch/GG-Karibik-Offline-v0.2.html", import.meta.url).href);
  await page.waitForFunction(() => Boolean((window as PreviewWindow).karibikPreview), undefined, { timeout: 60_000 });
}, 60_000);
afterAll(async () => browser?.close());
const camera = () => page.evaluate(() => (window as PreviewWindow).karibikPreview.view.getCamera());
it("boots offline and supports the complete overview, region navigation and island selection", async () => {
  expect(await page.locator("#error").textContent()).toBe("");
  expect(await page.evaluate(() => (window as PreviewWindow).karibikPreview.selfTest())).toMatchObject({
    ok: true,
    landPolygons: 1061,
    references: 21,
  });
  const initial = await camera();
  await page.locator("#plus").click();
  expect((await camera()).zoom).toBeGreaterThan(initial.zoom);
  await page.mouse.move(400, 400);
  const before = await camera();
  await page.mouse.down();
  await page.mouse.move(520, 400, { steps: 4 });
  await page.mouse.up();
  expect((await camera()).center).not.toEqual(before.center);
  await page.selectOption("#region", "kleine-antillen");
  expect((await camera()).zoom).toBeGreaterThan(initial.zoom);
  await page.locator("#fit").click();
  expect((await camera()).zoom).toBeCloseTo(initial.zoom, 8);
  await page.locator("#search").fill("Barbados");
  expect(await page.locator("#references button").count()).toBe(1);
  await page.locator("#references button").click();
  expect(await page.locator("#selection").textContent()).toContain("Barbados");
  expect(await page.locator("#selection").textContent()).toContain("13.160° N");
  // Use real pointer activation on another island marker.
  await page.locator("#fit").click();
  await page.locator('[data-atlas-kind="object"][data-atlas-id="reference-2"]').click();
  expect(await page.locator("#selection").textContent()).toContain("Jamaika");
  expect(requests.filter((u) => /^(https?|wss?):/.test(u))).toEqual([]);
  expect(errors).toEqual([]);
}, 60_000);
it("toggles layers, displays geographic coordinates and stays usable on a narrow screen", async () => {
  await page.locator("#grid").uncheck();
  expect(await page.locator('[data-atlas-kind="object"][data-atlas-type="graticule"]').count()).toBe(0);
  await page.locator("#markers").uncheck();
  expect(await page.locator('[data-atlas-kind="object"][data-atlas-type="island-reference"]').count()).toBe(0);
  await page.locator("#markers").check();
  await page.locator("#land").uncheck();
  expect(await page.locator('[data-atlas-kind="area"]').count()).toBe(0);
  await page.locator("#land").check();
  await page.mouse.move(500, 300);
  expect(await page.locator("#coordinates").textContent()).toMatch(/\d+\.\d{3}° N · \d+\.\d{3}° W/);
  await page.setViewportSize({ width: 390, height: 844 });
  const width = await page.evaluate(() => ({
    full: document.documentElement.scrollWidth,
    viewport: window.innerWidth,
  }));
  expect(width.full).toBeLessThanOrEqual(width.viewport);
  expect(await page.locator("#map").isVisible()).toBe(true);
  expect(errors).toEqual([]);
}, 60_000);
