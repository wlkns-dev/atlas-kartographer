import { cp, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { isAtlasError, serializeDocument, type Operation } from "atlas-kartographer";
import { openProject } from "../../tools/src/index.js";
import { pathSegments } from "../src/project/paths.js";
import {
  bundleText,
  loadFromBundle,
  loadFromSource,
  newProject,
  planSave,
  PROJECT_FILE,
  saveToSource,
  type ProjectSnapshot,
} from "../src/project/snapshot.js";
import { bundleSource, directorySource } from "../src/project/source.js";
import { EditorStore } from "../src/store.js";
import { FakeDirectory } from "./helpers/fake-fs.js";

const example = fileURLToPath(new URL("../../../examples/neutral-archipelago", import.meta.url));
const editorExample = fileURLToPath(new URL("../src/examples/neutral-archipelago.bundle.json", import.meta.url));
const temps: string[] = [];
afterEach(async () => {
  await Promise.all(temps.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

async function exampleDirectory(): Promise<FakeDirectory> {
  const dir = new FakeDirectory("neutral-archipelago");
  const walk = async (abs: string, rel: string) => {
    for (const e of await readdir(abs, { withFileTypes: true })) {
      if (e.isDirectory()) await walk(join(abs, e.name), `${rel}${e.name}/`);
      else dir.put(`${rel}${e.name}`, new Uint8Array(await readFile(join(abs, e.name))));
    }
  };
  await walk(example, "");
  return dir;
}

async function load(dir: FakeDirectory): Promise<ProjectSnapshot> {
  const r = await loadFromSource(directorySource(dir));
  if (!r.ok) throw new Error(JSON.stringify(r.diagnostics));
  return r.snapshot;
}

const rename = (name: string): Operation[] => [{ op: "map.update", map: "archipelago", set: { name } }];

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return isAtlasError(e) ? e.code : "other";
  }
  return "none";
};

describe("editor paths", () => {
  it("accepts project-relative paths and rejects everything else", () => {
    expect(pathSegments("assets/icons/a.png")).toEqual(["assets", "icons", "a.png"]);
    for (const bad of [
      "",
      "/etc/passwd",
      "C:/x",
      "a\\b",
      "../x",
      "a/../../x",
      "a/./b",
      "a//b",
      "%2e%2e/x",
      "a/%2E%2E/b",
      "a\u0000b",
      "%zz",
    ])
      expect(
        code(() => pathSegments(bad)),
        bad,
      ).toBe("ATLAS_PATH_OUTSIDE_PROJECT");
  });
});

describe("editor project loading", () => {
  it("loads a project directory with its assets", async () => {
    const snap = await load(await exampleDirectory());
    expect(snap.state.maps.map((m) => m.id)).toEqual(["archipelago", "harbor-town"]);
    expect([...snap.assets.keys()].sort()).toEqual([
      "assets/archipelago-east.svg",
      "assets/archipelago-west.svg",
      "assets/harbor-town.svg",
      "assets/icons/waypoint.png",
    ]);
    expect(snap.diagnostics).toEqual([]);
    expect(snap.raw.get(PROJECT_FILE)).toBe(await readFile(join(example, PROJECT_FILE), "utf8"));
  });

  it("matches openProject of the tools package (same state and revision)", async () => {
    const snap = await load(await exampleDirectory());
    const opened = await openProject(example);
    if (!opened.ok) throw new Error("example does not open");
    expect(snap.state).toEqual(opened.project.state());
  });

  it("reports missing and broken files", async () => {
    expect(await loadFromSource(directorySource(new FakeDirectory("empty")))).toMatchObject({
      ok: false,
      diagnostics: [{ code: "ATLAS_ARGUMENT_INVALID" }],
    });
    const broken = await exampleDirectory();
    broken.put("maps/archipelago.map.json", "{ nope");
    expect((await loadFromSource(directorySource(broken))).ok).toBe(false);
    const missing = await exampleDirectory();
    await (await missing.getDirectoryHandle("maps")).removeEntry("harbor-town.map.json");
    const r = await loadFromSource(directorySource(missing));
    expect(r).toMatchObject({ ok: false, diagnostics: [{ code: "ATLAS_MAP_UNKNOWN" }] });
    const badProject = new FakeDirectory("bad");
    badProject.put(PROJECT_FILE, "{}");
    expect((await loadFromSource(directorySource(badProject))).ok).toBe(false);
    const badRef = await exampleDirectory();
    const project = JSON.parse(badRef.text(PROJECT_FILE)!);
    project.maps[0].file = "maps/../../outside.map.json";
    badRef.put(PROJECT_FILE, JSON.stringify(project));
    const outside = await loadFromSource(directorySource(badRef));
    expect(outside.ok).toBe(false);
    const failing = directorySource(await exampleDirectory());
    const unreadable = await loadFromSource({
      ...failing,
      readText: (path) => (path.startsWith("maps/") ? Promise.reject(new Error("unreadable")) : failing.readText(path)),
    });
    expect(unreadable.ok).toBe(false);
    expect(unreadable.ok ? [] : unreadable.diagnostics.map((d) => d.code)).toEqual([
      "ATLAS_INTERNAL",
      "ATLAS_INTERNAL",
    ]);
  });

  it("reports missing assets as diagnostics", async () => {
    const dir = await exampleDirectory();
    await (await dir.getDirectoryHandle("assets")).removeEntry("harbor-town.svg");
    const snap = await load(dir);
    expect(snap.diagnostics.map((d) => d.code)).toContain("ATLAS_ASSET_MISSING");
    expect(snap.assets.has("assets/harbor-town.svg")).toBe(false);
  });

  it("loads bundles and the built-in example", async () => {
    const text = await readFile(join(example, "exports", "neutral-archipelago.bundle.json"), "utf8");
    const r = loadFromBundle(text);
    if (!r.ok) throw new Error("bundle");
    expect(r.snapshot.assets.size).toBe(4);
    expect(r.snapshot.raw.size).toBe(0);
    expect(loadFromBundle("{ nope").ok).toBe(false);
    const builtIn = JSON.parse(await readFile(editorExample, "utf8"));
    const original = JSON.parse(text);
    delete original.$schema;
    expect(builtIn).toEqual(original);
  });

  it("creates new projects", () => {
    const empty = newProject({ id: "world", name: "World" });
    expect(empty.state.maps).toEqual([]);
    const withMap = newProject({
      id: "world",
      name: "World",
      map: { id: "main", name: "Main", width: 800, height: 600 },
    });
    expect(withMap.state.maps[0]!.bounds).toEqual({ x: 0, y: 0, width: 800, height: 600 });
    expect(withMap.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    expect(planSave(withMap, withMap.state).writes.map(([p]) => p)).toEqual(["maps/main.map.json", PROJECT_FILE]);
    expect(code(() => newProject({ id: "Bad Id", name: "x" }))).toBe("ATLAS_VALIDATION_FAILED");
  });
});

describe("editor saving", () => {
  it("writes only changed files, canonically, maps before the project file", async () => {
    const dir = await exampleDirectory();
    const source = directorySource(dir);
    const snap = await load(dir);
    expect(planSave(snap, snap.state)).toEqual({ writes: [], removes: [], assets: [] });
    const store = new EditorStore();
    store.open({ snapshot: snap, source, name: "x" });
    expect(store.dirty).toBe(false);
    store.apply(rename("Isles"));
    expect(store.dirty).toBe(true);
    const r = await saveToSource(source, snap, store.state!);
    expect(r.written).toEqual(["maps/archipelago.map.json"]);
    expect(dir.writes).toEqual(["maps/archipelago.map.json"]);
    expect(dir.text("maps/archipelago.map.json")).toBe(serializeDocument("map", store.state!.maps[0]!));
    store.saved(r.snapshot, source, r.written);
    expect(store.dirty).toBe(false);

    store.apply([
      { op: "map.create", value: { id: "cave", name: "Cave", bounds: { x: 0, y: 0, width: 10, height: 10 } } },
    ] as Operation[]);
    const r2 = await saveToSource(source, store.project!.snapshot, store.state!);
    expect(r2.written).toEqual(["maps/cave.map.json", PROJECT_FILE]);
    store.saved(r2.snapshot, source, r2.written);

    store.apply([{ op: "map.remove", map: "cave" }]);
    const r3 = await saveToSource(source, store.project!.snapshot, store.state!);
    expect(r3.removed).toEqual(["maps/cave.map.json"]);
    expect(dir.text("maps/cave.map.json")).toBeUndefined();
    expect((await load(dir)).state).toEqual(store.state);
  });

  it("detects files changed on disk and can overwrite them", async () => {
    const dir = await exampleDirectory();
    const source = directorySource(dir);
    const snap = await load(dir);
    const state = (await import("atlas-kartographer")).applyOperations(snap.state, rename("Isles"));
    if (!state.ok) throw new Error("op");
    dir.put("maps/archipelago.map.json", dir.text("maps/archipelago.map.json") + "\n");
    await expect(saveToSource(source, snap, state.state)).rejects.toMatchObject({
      code: "ATLAS_REVISION_CONFLICT",
      details: { files: ["maps/archipelago.map.json"] },
    });
    const forced = await saveToSource(source, snap, state.state, { force: true });
    expect(forced.written).toEqual(["maps/archipelago.map.json"]);
  });

  it("saves a bundle or a new project into a directory with assets", async () => {
    const text = await readFile(join(example, "exports", "neutral-archipelago.bundle.json"), "utf8");
    const r = loadFromBundle(text);
    if (!r.ok) throw new Error("bundle");
    await expect(saveToSource(bundleSource("b.json"), r.snapshot, r.snapshot.state)).rejects.toMatchObject({
      code: "ATLAS_ARGUMENT_INVALID",
    });
    const target = new FakeDirectory("target");
    const saved = await saveToSource(directorySource(target), r.snapshot, r.snapshot.state, { full: true });
    expect(saved.written).toContain("assets/icons/waypoint.png");
    expect(saved.written[saved.written.length - 1]).toBe(PROJECT_FILE);
    expect(target.bytes("assets/icons/waypoint.png")).toEqual(r.snapshot.assets.get("assets/icons/waypoint.png"));
    const reloaded = await load(target);
    expect(reloaded.state).toEqual(r.snapshot.state);
    expect(reloaded.diagnostics).toEqual([]);
    expect(await directorySource(target).list()).toEqual(["assets", "atlas.project.json", "maps"]);
  });

  it("downloads bundles byte-identical to the CLI export", async () => {
    const d = await mkdtemp(join(tmpdir(), "atlas-017-"));
    temps.push(d);
    await cp(example, d, { recursive: true });
    const opened = await openProject(d);
    if (!opened.ok) throw new Error("example");
    await opened.project.exportBundle({ file: "exports/cli.bundle.json", embedAssets: true });
    const cli = await readFile(join(d, "exports", "cli.bundle.json"), "utf8");
    const snap = await load(await exampleDirectory());
    expect(bundleText(snap.state, snap.assets)).toBe(cli);
    expect(bundleText(snap.state, snap.assets, false)).not.toContain("data:");
  });
});

describe("editor directory source", () => {
  it("reads, writes, removes and lists through handles", async () => {
    const dir = new FakeDirectory("d");
    const s = directorySource(dir);
    expect(await s.readText("a/b.txt")).toBeUndefined();
    await s.write("a/b.txt", "hello");
    expect(await s.readText("a/b.txt")).toBe("hello");
    expect(await s.readBytes("a/b.txt")).toEqual(new TextEncoder().encode("hello"));
    expect(await s.readBytes("a/none.txt")).toBeUndefined();
    await s.remove("a/b.txt");
    await s.remove("a/b.txt");
    await s.remove("x/y.txt");
    dir.put(".hidden", "x");
    expect(await s.list()).toEqual(["a"]);
    await expect(s.write("../x", "no")).rejects.toMatchObject({ code: "ATLAS_PATH_OUTSIDE_PROJECT" });
    dir.put("file", "x");
    await expect(s.readText("file/inner.txt")).resolves.toBeUndefined();
    const broken = directorySource({
      ...dir,
      kind: "directory",
      name: "broken",
      getDirectoryHandle: () => Promise.reject(new Error("disk on fire")),
      getFileHandle: () => Promise.reject(new Error("disk on fire")),
      removeEntry: () => Promise.reject(new Error("disk on fire")),
      values: () => dir.values(),
    });
    await expect(broken.readText("a/b")).rejects.toThrow("disk on fire");
    await expect(broken.remove("a/b")).rejects.toThrow("disk on fire");
    const b = bundleSource("x.bundle.json");
    expect(await b.readText("x")).toBeUndefined();
    expect(await b.readBytes("x")).toBeUndefined();
    expect(await b.list()).toEqual([]);
    await expect(b.write("x", "y")).rejects.toThrow();
    await expect(b.remove("x")).rejects.toThrow();
  });
});

describe("editor store", () => {
  it("tracks map, selection and changes", async () => {
    const snap = await load(await exampleDirectory());
    const store = new EditorStore();
    const events: string[] = [];
    for (const e of ["open", "change", "map", "selection", "saved"] as const)
      store.on(e, (x) => events.push(`${e}:${JSON.stringify(x)}`));
    expect(store.dirty).toBe(false);
    expect(store.revision).toBeNull();
    expect(store.assets.size).toBe(0);
    expect(() => store.apply(rename("x"))).toThrow("No project");

    store.open({ snapshot: snap, source: null, name: "Beispiel" });
    expect(store.map).toBe("archipelago");
    expect(store.dirty).toBe(true); // no place to save yet
    expect(events[0]).toBe('open:{"name":"Beispiel"}');

    store.select("eastport");
    store.select("eastport");
    expect(store.selection).toBe("eastport");
    store.setMap("harbor-town");
    expect(store.selection).toBeNull();
    store.setMap("harbor-town");
    expect(() => store.setMap("nowhere")).toThrow("Unknown map");

    store.setMap("archipelago");
    store.select("eastport");
    const failed = store.apply([{ op: "object.remove", map: "archipelago", id: "atlantis" }]);
    expect(failed.ok).toBe(false);
    expect(store.selection).toBe("eastport");
    store.apply([{ op: "object.remove", map: "archipelago", id: "eastport" }]);
    expect(store.selection).toBeNull();
    store.apply([
      { op: "map.create", value: { id: "cave", name: "Cave", bounds: { x: 0, y: 0, width: 10, height: 10 } } },
    ] as Operation[]);
    store.setMap("cave");
    expect(store.apply([{ op: "map.remove", map: "cave" }]).ok).toBe(true);
    expect(store.map).toBe("archipelago");
    expect(store.diagnostics).toBeDefined();

    const unsubscribed: string[] = [];
    const off = store.on("change", () => unsubscribed.push("x"));
    off();
    store.apply(rename("ignored"));
    expect(unsubscribed).toEqual([]);

    store.saved(snap, directorySource(new FakeDirectory("x")), []);
    store.close();
    expect(store.state).toBeNull();
    expect(store.project).toBeNull();
    store.saved(snap, directorySource(new FakeDirectory("x")), []);
    expect(events.some((e) => e.startsWith("saved:"))).toBe(true);
  });
});
