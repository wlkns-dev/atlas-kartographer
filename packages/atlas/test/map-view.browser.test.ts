/**
 * MapView in a real browser (pre-installed Chromium via Playwright).
 * Archipelago (1000 × 600) in an 800 × 480 container: zoom 0.8 at fit,
 * screen = (world - [500, 300]) · 0.8 + [400, 240].
 */
import { afterAll, beforeAll, beforeEach, afterEach, describe, expect, it } from "vitest";
import { browserBundle, launchBrowser, rendererBundle, type Browser, type Page } from "./helpers/browser.js";
import { loadExample } from "./helpers/examples.js";
import type * as Renderer from "atlas-kartographer/renderer";
import type * as Core from "atlas-kartographer";
import type { MapView } from "atlas-kartographer/renderer";

let browser: Browser;
let page: Page;
let code: string;

beforeAll(async () => {
  [browser, code] = await Promise.all([launchBrowser(), rendererBundle()]);
}, 60_000);
afterAll(async () => browser?.close());

beforeEach(async () => {
  page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  await page.setContent(
    `<html><body style="margin:0"><div id="map" style="width:800px;height:480px"></div><button id="after">after</button></body></html>`,
  );
  await page.addScriptTag({ content: code });
});
afterEach(async () => page?.close());

type W = Window & {
  AtlasRenderer: typeof Renderer;
  view: MapView;
  events: [string, unknown][];
};

async function mount(options: Record<string, unknown> = {}) {
  const state = loadExample().state;
  await page.evaluate(
    ({ state, options }) => {
      const w = window as unknown as W;
      w.events = [];
      w.view = w.AtlasRenderer.createMapView(document.getElementById("map")!, state, {
        map: "archipelago",
        ...options,
      } as never);
      for (const ev of ["hover", "focus", "select", "activate", "camera"] as const) {
        w.view.on(ev, (e) => w.events.push([ev, e]));
      }
    },
    { state, options },
  );
}
const events = (type?: string) =>
  page.evaluate((t) => (window as unknown as W).events.filter(([k]) => !t || k === t).map(([, e]) => e), type);
const camera = () => page.evaluate(() => (window as unknown as W).view.getCamera());
const attr = (id: string, name: string) =>
  page.evaluate(
    ({ id, name }) => document.querySelector(`[data-atlas-id="${id}"][data-atlas-kind]`)?.getAttribute(name) ?? null,
    { id, name },
  );
const close = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe("MapView in the browser", () => {
  it("mounts an accessible, focusable scene fitted to the container", async () => {
    await mount();
    const info = await page.evaluate(() => {
      const svg = document.querySelector("#map > svg")!;
      return {
        width: svg.getAttribute("width"),
        role: svg.getAttribute("role"),
        label: svg.getAttribute("aria-label"),
        tabindex: svg.getAttribute("tabindex"),
        objects: [...svg.querySelectorAll('[data-atlas-kind="object"]')].map((e) => e.getAttribute("tabindex")),
      };
    });
    expect(info).toMatchObject({ width: "800", role: "application", label: "Archipelago", tabindex: "0" });
    expect(info.objects.every((t) => t === "0")).toBe(true);
    expect(await camera()).toEqual({ center: [500, 300], zoom: 0.8 });
  });

  it("hovers objects and updates only the affected nodes", async () => {
    await mount();
    await page.evaluate(() => {
      (document.querySelector('[data-atlas-id="northhaven"]') as unknown as { marker: boolean }).marker = true;
    });
    await page.mouse.move(608, 200); // eastport
    expect(await events("hover")).toEqual([{ id: "eastport" }]);
    expect(await attr("eastport", "class")).toContain("atlas-state-hover");
    expect(
      await page.evaluate(
        () => (document.querySelector('[data-atlas-id="northhaven"]') as unknown as { marker?: boolean }).marker,
      ),
    ).toBe(true);
    await page.mouse.move(400, 470); // open sea
    expect(await events("hover")).toEqual([{ id: "eastport" }, { id: null }]);
    expect(await attr("eastport", "class")).not.toContain("atlas-state-hover");
  });

  it("selects and activates on click, clears on empty click", async () => {
    await mount();
    await page.mouse.click(608, 200);
    expect(await events("select")).toEqual([{ id: "eastport", previous: null }]);
    expect(await events("activate")).toEqual([{ id: "eastport", via: "pointer" }]);
    expect(await attr("eastport", "data-atlas-state")).toContain("selected");
    await page.mouse.click(400, 470);
    expect(await events("select")).toEqual([
      { id: "eastport", previous: null },
      { id: null, previous: "eastport" },
    ]);
  });

  it("pans by dragging without selecting", async () => {
    await mount();
    await page.evaluate(() => (window as unknown as W).view.zoomTo(1.6));
    const before = await camera();
    await page.mouse.move(608, 200);
    await page.mouse.down();
    await page.mouse.move(508, 200, { steps: 5 });
    await page.mouse.up();
    const after = await camera();
    close(after.center[0] - before.center[0], 100 / 1.6);
    close(after.center[1], before.center[1]);
    expect(await events("select")).toEqual([]);
    expect(await events("activate")).toEqual([]);
  });

  it("zooms with the wheel around the pointer", async () => {
    await mount();
    await page.mouse.move(608, 200);
    await page.mouse.wheel(0, -300);
    const cam = await camera();
    close(cam.zoom, 1.6);
    const world = await page.evaluate(() => (window as unknown as W).view.screenToWorld([608, 200]));
    close(world[0], 760);
    close(world[1], 250);
  });

  it("pinch-zooms with two touch pointers", async () => {
    await mount();
    await page.evaluate(() => {
      const svg = document.querySelector("#map > svg")!;
      const fire = (type: string, id: number, x: number, y: number) =>
        svg.dispatchEvent(
          new PointerEvent(type, { pointerId: id, pointerType: "touch", clientX: x, clientY: y, bubbles: true }),
        );
      fire("pointerdown", 1, 300, 240);
      fire("pointerdown", 2, 500, 240);
      fire("pointermove", 2, 600, 240);
      fire("pointerup", 2, 600, 240);
      fire("pointerup", 1, 300, 240);
    });
    const cam = await camera();
    close(cam.zoom, 1.2);
    const world = await page.evaluate(() => (window as unknown as W).view.screenToWorld([450, 240]));
    close(world[0], 500);
    close(world[1], 300);
    expect(await events("select")).toEqual([]);
  });

  it("supports keyboard: tab to objects, enter, escape, arrows, zoom, reset", async () => {
    await mount();
    await page.keyboard.press("Tab"); // map
    await page.keyboard.press("+");
    close((await camera()).zoom, 1);
    await page.keyboard.press("ArrowRight");
    close((await camera()).center[0], 500 + 64);
    await page.keyboard.press("0");
    expect(await camera()).toEqual({ center: [500, 300], zoom: 0.8 });

    await page.keyboard.press("Tab"); // first object in draw order
    expect(await events("focus")).toEqual([{ id: "route-north-east" }]);
    await page.keyboard.press("Enter");
    expect(await events("activate")).toEqual([{ id: "route-north-east", via: "keyboard" }]);
    // focus survives the partial re-render
    expect(await page.evaluate(() => document.activeElement?.getAttribute("data-atlas-id"))).toBe("route-north-east");
    expect(await attr("route-north-east", "data-atlas-state")).toBe("focus selected");
    await page.keyboard.press("Escape");
    expect(await page.evaluate(() => (window as unknown as W).view.getSelection())).toBeNull();
    await page.keyboard.press("Tab");
    expect((await events("focus")).at(-1)).toEqual({ id: "eastport" });
    // leaving the map clears the focus state
    await page.evaluate(() => document.getElementById("after")!.focus());
    expect((await events("focus")).at(-1)).toEqual({ id: null });
  });

  it("applies consumer states before interaction states", async () => {
    await mount();
    await page.evaluate(() => (window as unknown as W).view.setObjectStates("eastport", ["current"]));
    expect(await attr("eastport", "data-atlas-state")).toBe("current");
    await page.mouse.move(608, 200);
    expect(await attr("eastport", "data-atlas-state")).toBe("current hover");
    await page.evaluate(() => (window as unknown as W).view.setObjectStates("eastport", null));
    expect(await attr("eastport", "data-atlas-state")).toBe("hover");
  });

  it("updates data, map, camera targets and hit tests through the API", async () => {
    await mount();
    await page.evaluate(() => (window as unknown as W).view.select("eastport"));
    const renamed = loadExample().state as unknown as { maps: { objects: { id: string; name: string }[] }[] };
    renamed.maps[0]!.objects.find((o) => o.id === "northhaven")!.name = "New Haven";
    renamed.maps[0]!.objects = renamed.maps[0]!.objects.filter((o) => o.id !== "eastport");
    await page.evaluate((s) => (window as unknown as W).view.setState(s as never), renamed);
    expect(await attr("northhaven", "aria-label")).toBe("New Haven");
    expect((await events("select")).at(-1)).toEqual({ id: null, previous: "eastport" });
    // A selected area survives new definitions (only removed items are dropped).
    await page.evaluate(() => (window as unknown as W).view.select("reef"));
    await page.evaluate((s) => (window as unknown as W).view.setState(s as never), renamed);
    expect(await page.evaluate(() => (window as unknown as W).view.getSelection())).toBe("reef");

    expect(await page.evaluate(() => (window as unknown as W).view.hitTest([144, 112]))).toBe("northhaven");
    expect(await page.evaluate(() => (window as unknown as W).view.hitTest([400, 470]))).toBeNull();

    // Fitting the west region alone would need zoom < minimum: the whole map stays in view.
    await page.evaluate(() => (window as unknown as W).view.fit({ region: "west" }));
    expect(await camera()).toEqual({ center: [500, 300], zoom: 0.8 });
    await page.evaluate(() => (window as unknown as W).view.fit({ areas: ["isle-south"] }));
    close((await camera()).center[0], 320);
    close((await camera()).center[1], 470);
    await page.evaluate(() => (window as unknown as W).view.centerOn([300, 300], 2));
    expect(await camera()).toEqual({ center: [300, 300], zoom: 2 });

    await page.evaluate(() => (window as unknown as W).view.setMap("harbor-town"));
    expect(await page.evaluate(() => document.querySelector("#map > svg")!.getAttribute("data-atlas-map"))).toBe(
      "harbor-town",
    );
    expect(
      await page.evaluate(() => {
        try {
          (window as unknown as W).view.setMap("nope");
        } catch (e) {
          return (e as { code: string }).code;
        }
      }),
    ).toBe("ATLAS_MAP_UNKNOWN");
    expect(await page.evaluate(() => document.querySelector("#map > svg")!.getAttribute("data-atlas-map"))).toBe(
      "harbor-town",
    );
  });

  it("keeps the view on the map unless unconstrained", async () => {
    await mount();
    await page.evaluate(() => (window as unknown as W).view.setCamera({ center: [-5000, 0], zoom: 0.1 }));
    expect(await camera()).toEqual({ center: [500, 300], zoom: 0.8 });
    await page.evaluate(() => (window as unknown as W).view.destroy());
    await mount({ constrain: "none" });
    await page.evaluate(() => (window as unknown as W).view.setCamera({ center: [-5000, 0], zoom: 0.5 }));
    expect(await camera()).toEqual({ center: [-5000, 0], zoom: 0.5 });
  });

  it("follows container resizes", async () => {
    await mount();
    await page.evaluate(() => {
      document.getElementById("map")!.style.width = "400px";
    });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    expect(await page.evaluate(() => document.querySelector("#map > svg")!.getAttribute("width"))).toBe("400");
  });

  it("can disable interaction and be destroyed", async () => {
    await mount({ interaction: { pan: false, zoom: false, keyboard: false, select: false } });
    expect(await page.evaluate(() => document.querySelector("#map > svg")!.hasAttribute("tabindex"))).toBe(false);
    await page.mouse.move(608, 200);
    await page.mouse.wheel(0, -300);
    await page.mouse.click(608, 200);
    expect((await camera()).zoom).toBe(0.8);
    expect(await events("select")).toEqual([]);
    expect(await events("activate")).toEqual([{ id: "eastport", via: "pointer" }]);
    await page.evaluate(() => (window as unknown as W).view.destroy());
    expect(await page.evaluate(() => document.getElementById("map")!.children.length)).toBe(0);
  });
});

describe("Atlas runtime + MapView", () => {
  it("renders the overlay and follows model events through connectAtlas", async () => {
    await page.addScriptTag({ content: await browserBundle() });
    const { state, runtime } = loadExample();
    const result = await page.evaluate(
      ({ state, runtime }) => {
        type A = typeof Core & { renderer: typeof Renderer };
        const A = (window as unknown as { Atlas: A }).Atlas;
        const atlas = A.createAtlas();
        atlas.loadProject(state.project, state.maps);
        const view = A.renderer.createMapView(document.getElementById("map")!, atlas.state(), { map: "archipelago" });
        const stop = A.renderer.connectAtlas(view, atlas);
        const ids = () =>
          [...document.querySelectorAll('[data-atlas-kind="object"]')].map((e) => e.getAttribute("data-atlas-id"));
        const out: Record<string, unknown> = { before: ids() };
        atlas.runtime.restore(runtime);
        out.restored = ids();
        out.current = document
          .querySelector('[data-atlas-id="northhaven"][data-atlas-kind]')
          ?.getAttribute("data-atlas-state");
        atlas.map("archipelago").objects.create({
          id: "flare",
          type: "waypoint",
          name: "Flare",
          geometry: { type: "Point", coordinates: [520, 330] },
        });
        out.created = ids().includes("flare");
        atlas.runtime.expire(10);
        out.expired = ids().includes("beacon-1");
        stop();
        atlas.map("archipelago").objects.remove("flare");
        out.afterStop = ids().includes("flare");
        return out;
      },
      { state, runtime },
    );
    expect(result.before).not.toContain("beacon-1");
    expect(result.restored).toContain("beacon-1");
    expect(result.restored).not.toContain("southwatch");
    expect(result.current).toBe("current");
    expect(result).toMatchObject({ created: true, expired: false, afterStop: true });
  });
});

describe("offline demo (self-contained, library inlined)", () => {
  it("runs, passes the self-test and supports operations, undo and the detail map", async () => {
    const { bundleBrowser } = await import("../scripts/browser-build.mjs");
    const { renderDemo, readExampleBundle } = await import("../../../scripts/lib/demo.mjs");
    const { min } = await bundleBrowser();
    const errors: string[] = [];
    const p = page as Page & { on(e: string, fn: (x: { message: string }) => void): void };
    p.on("pageerror", (e) => errors.push(e.message));
    await page.setContent(renderDemo({ atlas: { inline: min }, bundle: readExampleBundle() }));
    const read = () =>
      page.evaluate(() => ({
        selftest: document.getElementById("selftest")!.textContent,
        error: document.getElementById("error")!.textContent,
        waypoints: document.querySelectorAll('[data-atlas-type="waypoint"][data-atlas-kind="object"]').length,
        undo: (document.getElementById("undo") as HTMLButtonElement).disabled,
        map: document.querySelector("#map svg")?.getAttribute("data-atlas-map"),
      }));
    expect(await read()).toEqual({
      selftest: "self-test ok (21 checks)",
      error: "",
      waypoints: 1,
      undo: true,
      map: "archipelago",
    });
    await page.evaluate(() => document.getElementById("add")!.click());
    expect((await read()).waypoints).toBe(2);
    await page.evaluate(() => document.getElementById("undo")!.click());
    expect(await read()).toMatchObject({ waypoints: 1, undo: true });
    await page.evaluate(() =>
      (window as unknown as { atlasDemo: { view: MapView } }).atlasDemo.view.select("northhaven"),
    );
    await page.evaluate(() => (document.querySelector("[data-open]") as HTMLElement).click());
    expect((await read()).map).toBe("harbor-town");
    expect(errors).toEqual([]);
  }, 60_000);
});

describe("integration example Gold & Gischt (adapter template, ATLAS-023)", () => {
  it("plans trips by clicking places, places missions at sea, opens the town and saves/loads", async () => {
    const { bundleBrowser } = await import("../scripts/browser-build.mjs");
    const { renderIntegration, readAdapter, readKaribikBundle } = await import("../../../scripts/lib/integration.mjs");
    const { min } = await bundleBrowser();
    const html = renderIntegration({ atlas: { inline: min }, adapter: readAdapter(), bundle: readKaribikBundle() });
    const errors: string[] = [];
    const requests: string[] = [];
    const p = page as Page & { on(e: string, fn: (x: { message: string; url(): string }) => void): void };
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("request", (r) => requests.push(r.url()));
    const clickObject = async (id: string) => {
      const c = await page.evaluate((oid) => {
        const r = document.querySelector(`[data-atlas-id="${oid}"]`)!.getBoundingClientRect();
        return [r.x + r.width / 2, r.y + r.height / 2] as const;
      }, id);
      await page.mouse.click(c[0], c[1]);
    };
    type Demo = {
      map: {
        atlas: Core.Atlas;
        currentMap(): string;
      };
      game(): { p: number; plan: number[] };
    };
    const read = () =>
      page.evaluate(() => {
        const d = (window as unknown as { gameDemo: Demo }).gameDemo;
        const world = d.map.atlas.map("karibik");
        const mission = world.objects.get("mission-1");
        return {
          error: document.getElementById("error")!.textContent,
          current: document.getElementById("current")!.textContent,
          game: d.game(),
          plan: world.objects.get("plan")?.geometry.coordinates ?? null,
          currentState: world.objects.get("ort_port_royal")?.state ?? null,
          mission: mission ? mission.geometry.coordinates : null,
          missionOnLand: mission
            ? world.areas.at(mission.geometry.coordinates as [number, number], { types: ["land", "reef"] }).length > 0
            : null,
          map: d.map.currentMap(),
          log: document.getElementById("log")!.textContent,
        };
      });

    await page.setContent(html);
    expect(await read()).toMatchObject({ error: "", current: "Port Royal", currentState: "current", plan: null });
    await clickObject("ort_tortuga");
    expect(await read()).toMatchObject({
      game: { p: 0, plan: [3] },
      plan: [
        [31, 46],
        [58, 36],
      ],
    });
    await page.evaluate(() => document.getElementById("mission")!.click());
    const first = await read();
    expect(first.missionOnLand).toBe(false);

    // Save, travel, load: place, plan and marker come back.
    await page.evaluate(() => document.getElementById("save")!.click());
    await page.evaluate(() => document.getElementById("travel")!.click());
    expect(await read()).toMatchObject({ current: "Tortuga", currentState: null, plan: null });
    await page.evaluate(() => document.getElementById("load")!.click());
    expect(await read()).toMatchObject({
      current: "Port Royal",
      currentState: "current",
      game: { plan: [3] },
      mission: first.mission,
    });

    // Town view: a building yields its game id.
    await page.evaluate(() => document.getElementById("town")!.click());
    expect((await read()).map).toBe("stadt-port-royal");
    await clickObject("tav_0001");
    expect((await read()).log).toContain("Gebäude geöffnet: tav_0001");

    // Same seed → same mission position.
    await page.setContent(html);
    await page.evaluate(() => document.getElementById("mission")!.click());
    expect((await read()).mission).toEqual(first.mission);
    expect(errors).toEqual([]);
    expect(requests.filter((u) => !u.startsWith("about:") && !u.startsWith("data:"))).toEqual([]);
  }, 60_000);
});

describe("handbook example docs/handbuch/beispiele/karte.html (ATLAS-028)", () => {
  it("shows the Karibik sea chart, highlights the current place and reacts to clicks", async () => {
    const { readFileSync } = await import("node:fs");
    const { bundleBrowser } = await import("../scripts/browser-build.mjs");
    const { readKaribikBundle } = await import("../../../scripts/lib/integration.mjs");
    const { min } = await bundleBrowser();
    const page0 = readFileSync(new URL("../../../docs/handbuch/beispiele/karte.html", import.meta.url), "utf8");
    const bundle = JSON.stringify(JSON.parse(readKaribikBundle())).replace(/</g, "\\u003c");
    const html = page0
      .replace('<script src="atlas.iife.min.js"></script>', () => `<script>${min}</script>`)
      .replace(/>\s*BUNDLE\s*</, () => `>${bundle}<`);
    expect(html).not.toContain("BUNDLE");
    const errors: string[] = [];
    (page as Page & { on(e: string, fn: (x: { message: string }) => void): void }).on("pageerror", (e) =>
      errors.push(e.message),
    );
    await page.setContent(html);
    const state = await page.evaluate(() => ({
      map: document.querySelector("#karte svg")?.getAttribute("data-atlas-map"),
      current: document.querySelector('[data-atlas-id="ort_port_royal"]')?.getAttribute("data-atlas-state"),
    }));
    expect(state.map).toBe("karibik");
    expect(state.current).toContain("current");
    const c = await page.evaluate(() => {
      const r = document.querySelector('[data-atlas-id="ort_tortuga"]')!.getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2] as const;
    });
    await page.mouse.click(c[0], c[1]);
    expect(await page.evaluate(() => document.title)).toBe("Tortuga");
    expect(errors).toEqual([]);
  }, 60_000);
});
