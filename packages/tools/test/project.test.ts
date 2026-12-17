import { cp, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { computeRevision, isAtlasError, readBundle, type Operation } from "atlas-kartographer";
import {
  checkRelativePath,
  createProject,
  createSandbox,
  hashFile,
  identifyImage,
  inspectSvg,
  openProject,
  readJournal,
  writeFileAtomic,
  type ProjectDirectory,
} from "../src/index.js";

const example = fileURLToPath(new URL("../../../examples/neutral-archipelago", import.meta.url));
const fixedClock = () => new Date("2026-12-17T12:00:00.000Z");
const temps: string[] = [];
afterEach(async () => {
  await Promise.all(temps.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

async function tempDir(): Promise<string> {
  const d = await mkdtemp(join(tmpdir(), "atlas-013-"));
  temps.push(d);
  return d;
}

async function copyExample(): Promise<string> {
  const d = await tempDir();
  await cp(example, d, { recursive: true });
  return d;
}

async function open(root: string, options: Parameters<typeof openProject>[1] = {}): Promise<ProjectDirectory> {
  const r = await openProject(root, { clock: fixedClock, ...options });
  if (!r.ok) throw new Error(JSON.stringify(r.diagnostics));
  return r.project;
}

async function snapshotFiles(root: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const walk = async (dir: string, prefix: string) => {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const rel = prefix + e.name;
      if (e.isDirectory()) await walk(join(dir, e.name), `${rel}/`);
      else out[rel] = (await readFile(join(dir, e.name))).toString("base64");
    }
  };
  await walk(root, "");
  return out;
}

const codeOf = async (p: Promise<unknown>): Promise<string | undefined> => {
  try {
    await p;
  } catch (e) {
    return isAtlasError(e) ? e.code : `non-atlas: ${String(e)}`;
  }
  return undefined;
};

const lighthouse: Operation = {
  op: "object.create",
  map: "archipelago",
  value: {
    id: "lighthouse",
    type: "waypoint",
    name: "Lighthouse",
    geometry: { type: "Point", coordinates: [600, 120] },
  },
} as Operation;

const PNG_1x1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

describe("path sandbox", () => {
  it("accepts and normalizes project-relative paths", () => {
    expect(checkRelativePath("assets/a.png")).toBe("assets/a.png");
    expect(checkRelativePath("assets//icons/a.png")).toBe("assets/icons/a.png");
    expect(checkRelativePath(".atlas/journal.jsonl")).toBe(".atlas/journal.jsonl");
    expect(checkRelativePath("a..b/c")).toBe("a..b/c");
  });

  it.each([
    ["", "empty"],
    ["/etc/passwd", "absolute"],
    ["C:/Windows/win.ini", "drive"],
    ["c:relative", "drive"],
    ["..\\secret", "backslash"],
    ["assets\\..\\x", "backslash"],
    ["../outside", "dotdot"],
    ["assets/../../outside", "dotdot"],
    ["assets/./a.png", "dot"],
    ["%2e%2e/outside", "encoded"],
    ["assets/%2E%2E/%2e%2e/x", "encoded"],
    ["..%2Fx", "encoded slash"],
    ["%2e%2e%5cx", "encoded backslash"],
    ["%zz", "bad encoding"],
    ["a\u0000b", "nul"],
    ["a\nb", "control"],
  ])("rejects %j (%s)", (p) => {
    let code: string | undefined;
    try {
      checkRelativePath(p);
    } catch (e) {
      code = isAtlasError(e) ? e.code : "other";
    }
    expect(code).toBe("ATLAS_PATH_OUTSIDE_PROJECT");
  });

  it("rejects non-strings", () => {
    expect(() => checkRelativePath(42)).toThrow(/not allowed/);
  });

  it("blocks symlinks that leave the project and allows internal ones", async () => {
    const root = await tempDir();
    const outside = await tempDir();
    await writeFile(join(outside, "secret.txt"), "x");
    await mkdir(join(root, "assets"));
    await symlink(outside, join(root, "assets", "escape"));
    await symlink(join(root, "assets"), join(root, "alias"));
    const sb = await createSandbox(root);
    expect(await codeOf(sb.resolve("assets/escape/secret.txt"))).toBe("ATLAS_PATH_OUTSIDE_PROJECT");
    expect(await codeOf(sb.resolve("assets/escape/new/deeper.png"))).toBe("ATLAS_PATH_OUTSIDE_PROJECT");
    expect(await sb.resolve("alias/new.png")).toBe(join(sb.root, "alias", "new.png"));
    expect(sb.relativeOf(join(sb.root, "assets", "a.png"))).toBe("assets/a.png");
    expect(() => sb.relativeOf(outside)).toThrow();
    expect(await codeOf(createSandbox(join(root, "missing")))).toBe("ATLAS_ARGUMENT_INVALID");
  });
});

describe("atomic writes", () => {
  it("replaces content and leaves no temporary files", async () => {
    const d = await tempDir();
    const f = join(d, "sub", "file.json");
    await writeFileAtomic(f, "one");
    await writeFileAtomic(f, "two");
    expect(await readFile(f, "utf8")).toBe("two");
    expect(await readdir(join(d, "sub"))).toEqual(["file.json"]);
  });

  it("cleans up when the rename fails", async () => {
    const d = await tempDir();
    await mkdir(join(d, "target"));
    await mkdir(join(d, "target", "occupied"));
    await expect(writeFileAtomic(join(d, "target"), "x")).rejects.toThrow();
    expect((await readdir(d)).filter((n) => n.endsWith(".tmp"))).toEqual([]);
  });
});

describe("openProject", () => {
  it("opens the neutral example without errors and with the canonical revision", async () => {
    const root = await copyExample();
    const p = await open(root);
    expect(p.diagnostics().filter((d) => d.severity === "error")).toEqual([]);
    expect(p.state().maps.map((m) => m.id)).toEqual(["archipelago", "harbor-town"]);
    expect(p.revision()).toBe(computeRevision(p.state()));
    expect(await p.externalChanges()).toEqual([]);
  });

  it("fails on missing project file, broken JSON or missing map files", async () => {
    expect((await openProject(await tempDir())).ok).toBe(false);
    const broken = await copyExample();
    await writeFile(join(broken, "maps/archipelago.map.json"), "{");
    const r1 = await openProject(broken);
    expect(r1.ok === false && r1.diagnostics[0]?.file).toBe("maps/archipelago.map.json");
    const missing = await copyExample();
    await rm(join(missing, "maps/harbor-town.map.json"));
    const r2 = await openProject(missing);
    expect(r2.ok === false && r2.diagnostics.map((d) => d.code)).toEqual(["ATLAS_MAP_UNKNOWN"]);
    const badProject = await copyExample();
    await writeFile(join(badProject, "atlas.project.json"), "[]");
    expect((await openProject(badProject)).ok).toBe(false);
  });

  it("refuses map files outside the project", async () => {
    const root = await copyExample();
    const project = JSON.parse(await readFile(join(root, "atlas.project.json"), "utf8"));
    project.maps[0].file = "../evil.map.json";
    await writeFile(join(root, "atlas.project.json"), JSON.stringify(project));
    const r = await openProject(root);
    expect(r.ok).toBe(false);
  });

  it("reports missing assets as diagnostics, not as failure", async () => {
    const root = await copyExample();
    await rm(join(root, "assets/harbor-town.svg"));
    const r = await openProject(root);
    expect(r.ok).toBe(true);
    expect(r.diagnostics.map((d) => d.code)).toContain("ATLAS_ASSET_MISSING");
  });
});

describe("apply", () => {
  it("writes only the changed map, canonically, and journals the change", async () => {
    const root = await copyExample();
    const before = await snapshotFiles(root);
    const p = await open(root);
    const r = await p.apply([lighthouse], { tool: "test" });
    expect(r.ok).toBe(true);
    expect(r.files).toEqual(["maps/archipelago.map.json"]);
    const after = await snapshotFiles(root);
    const changed = Object.keys(after).filter((k) => after[k] !== before[k]);
    expect(changed.sort()).toEqual([".atlas/journal.jsonl", "maps/archipelago.map.json"]);
    const reopened = await open(root);
    expect(reopened.revision()).toBe(p.revision());
    expect(reopened.state().maps[0]!.objects.map((o) => o.id)).toContain("lighthouse");
    const journal = await readJournal(join(root, ".atlas/journal.jsonl"));
    expect(journal).toEqual([
      {
        time: "2026-12-17T12:00:00.000Z",
        tool: "test",
        action: "operations",
        operations: [lighthouse],
        revisionBefore: r.ok ? r.previousRevision : "",
        revisionAfter: p.revision(),
        files: ["maps/archipelago.map.json"],
      },
    ]);
  });

  it("leaves files byte-identical on dry runs, failures and no-ops", async () => {
    const root = await copyExample();
    const before = await snapshotFiles(root);
    const p = await open(root);
    expect((await p.apply([lighthouse], { dryRun: true })).ok).toBe(true);
    const failed = await p.apply([lighthouse, { op: "object.remove", map: "archipelago", id: "ghost" } as Operation]);
    expect(failed.ok === false && failed.failedIndex).toBe(1);
    expect((await p.apply([])).files).toEqual([]);
    expect(await snapshotFiles(root)).toEqual(before);
  });

  it("creates and removes map files and updates the project file", async () => {
    const root = await copyExample();
    const p = await open(root);
    const created = await p.apply([
      {
        op: "map.create",
        value: { id: "cave", name: "Cave", bounds: { x: 0, y: 0, width: 10, height: 10 } },
      } as Operation,
    ]);
    expect(created.files).toEqual(["atlas.project.json", "maps/cave.map.json"]);
    expect(JSON.parse(await readFile(join(root, "maps/cave.map.json"), "utf8")).id).toBe("cave");
    const removed = await p.apply([{ op: "map.remove", map: "cave" } as Operation]);
    expect(removed.files).toEqual(["atlas.project.json", "maps/cave.map.json"]);
    await expect(stat(join(root, "maps/cave.map.json"))).rejects.toThrow();
    expect((await open(root)).revision()).toBe(p.revision());
  });

  it("detects external changes, refuses to write and recovers after reload", async () => {
    const root = await copyExample();
    const p = await open(root);
    const file = join(root, "maps/archipelago.map.json");
    const edited = (await readFile(file, "utf8")).replace('"Archipelago"', '"Archipelago (edited)"');
    await writeFile(file, edited);
    expect(await p.externalChanges()).toEqual(["maps/archipelago.map.json"]);
    const err = await codeOf(p.apply([lighthouse]));
    expect(err).toBe("ATLAS_REVISION_CONFLICT");
    expect(await readFile(file, "utf8")).toBe(edited);
    expect(await p.reload()).toEqual(expect.any(Array));
    expect(p.state().maps[0]!.name).toBe("Archipelago (edited)");
    expect((await p.apply([lighthouse])).ok).toBe(true);
    // A failed reload keeps the previous state.
    await writeFile(join(root, "atlas.project.json"), "{");
    expect((await p.reload())[0]?.code).toBe("ATLAS_SCHEMA_INVALID");
    expect(p.state().maps).toHaveLength(2);
  });

  it("honours expectedRevision and read-only mode", async () => {
    const root = await copyExample();
    const p = await open(root);
    const r = await p.apply([lighthouse], { expectedRevision: "r-wrong" });
    expect(r.ok === false && r.error.code).toBe("ATLAS_REVISION_CONFLICT");
    const ro = await open(root, { readOnly: true });
    expect(ro.readOnly).toBe(true);
    expect(await codeOf(ro.apply([lighthouse]))).toBe("ATLAS_ARGUMENT_INVALID");
    expect((await ro.apply([lighthouse], { dryRun: true })).ok).toBe(true);
  });

  it("serializes concurrent writes", async () => {
    const root = await copyExample();
    const p = await open(root, { journal: false });
    const ops = ["a", "b", "c"].map(
      (id) =>
        ({
          op: "object.create",
          map: "archipelago",
          value: { id, type: "waypoint", name: id, geometry: { type: "Point", coordinates: [10, 10] } },
        }) as Operation,
    );
    const results = await Promise.all(ops.map((op) => p.apply([op])));
    expect(results.every((r) => r.ok)).toBe(true);
    const ids = (await open(root)).state().maps[0]!.objects.map((o) => o.id);
    expect(ids).toEqual(expect.arrayContaining(["a", "b", "c"]));
    await expect(stat(join(root, ".atlas"))).rejects.toThrow();
  });
});

describe("journal and hashes", () => {
  it("skips a torn last line and surfaces real read errors", async () => {
    const d = await tempDir();
    const f = join(d, "journal.jsonl");
    await writeFile(f, '{"tool":"a","action":"export","files":[],"time":"t"}\n\n{"tool":"b",');
    expect((await readJournal(f)).map((e) => e.tool)).toEqual(["a"]);
    expect(await readJournal(join(d, "none.jsonl"))).toEqual([]);
    await expect(readJournal(d)).rejects.toThrow();
    await expect(hashFile(d)).rejects.toThrow();
    expect(await hashFile(join(d, "none"))).toBeNull();
  });
});

describe("createProject", () => {
  it("creates a project in an empty directory and refuses non-empty ones", async () => {
    const root = await tempDir();
    await mkdir(join(root, ".git"));
    await createProject(root, { id: "demo", name: "Demo", description: "test", clock: fixedClock });
    const p = await open(root);
    expect(p.state().project).toMatchObject({ id: "demo", name: "Demo", maps: [] });
    expect((await readJournal(join(root, ".atlas/journal.jsonl")))[0]?.action).toBe("project.create");
    expect(await codeOf(createProject(root, { id: "demo", name: "Demo" }))).toBe("ATLAS_WRITE_WOULD_OVERWRITE");
    expect(await codeOf(createProject(await tempDir(), { id: "Bad Id", name: "x" }))).toBe("ATLAS_VALIDATION_FAILED");
    const quiet = await tempDir();
    await createProject(quiet, { id: "q", name: "Q", journal: false });
    expect(await readdir(quiet)).toEqual(["atlas.project.json"]);
  });
});

describe("importAsset", () => {
  it("copies an image inside the project, reads its size and journals it", async () => {
    const root = await copyExample();
    const p = await open(root);
    const a = await p.importAsset({ from: "assets/icons/waypoint.png", to: "assets/copy/waypoint.png" });
    expect(a).toMatchObject({ path: "assets/copy/waypoint.png", format: "png", mediaType: "image/png", copied: true });
    expect(a.width).toBeGreaterThan(0);
    expect((await readJournal(join(root, ".atlas/journal.jsonl"))).at(-1)).toMatchObject({
      action: "asset.import",
      files: ["assets/copy/waypoint.png"],
    });
    const same = await p.importAsset({ from: "assets/archipelago-west.svg" });
    expect(same).toMatchObject({ path: "assets/archipelago-west.svg", copied: false, format: "svg" });
    expect(same.width).toBeGreaterThan(0);
  });

  it("protects existing files and honours dry runs", async () => {
    const root = await copyExample();
    const p = await open(root);
    const opts = { from: "assets/icons/waypoint.png", to: "assets/harbor-town.svg" };
    // Extension says svg, content is png.
    expect(await codeOf(p.importAsset(opts))).toBe("ATLAS_ASSET_PATH_INVALID");
    await writeFile(join(root, "assets/other.png"), PNG_1x1);
    const target = { from: "assets/other.png", to: "assets/icons/waypoint.png" };
    expect(await codeOf(p.importAsset(target))).toBe("ATLAS_WRITE_WOULD_OVERWRITE");
    expect(await codeOf(p.importAsset({ ...target, dryRun: true }))).toBe("ATLAS_WRITE_WOULD_OVERWRITE");
    const before = await readFile(join(root, "assets/icons/waypoint.png"));
    expect((await p.importAsset({ ...target, dryRun: true, overwrite: true })).copied).toBe(false);
    expect(await readFile(join(root, "assets/icons/waypoint.png"))).toEqual(before);
    expect((await p.importAsset({ ...target, overwrite: true })).copied).toBe(true);
    // Identical content: nothing to do, no overwrite needed.
    expect((await p.importAsset(target)).copied).toBe(false);
  });

  it("reads only inside the project unless external sources are allowed", async () => {
    const root = await copyExample();
    const outside = await tempDir();
    await writeFile(join(outside, "ext.png"), PNG_1x1);
    const p = await open(root);
    expect(await codeOf(p.importAsset({ from: join(outside, "ext.png") }))).toBe("ATLAS_PATH_OUTSIDE_PROJECT");
    expect(await codeOf(p.importAsset({ from: "../ext.png" }))).toBe("ATLAS_PATH_OUTSIDE_PROJECT");
    const ext = await p.importAsset({ from: join(outside, "ext.png"), allowExternal: true });
    expect(ext).toMatchObject({ path: "assets/ext.png", width: 1, height: 1, copied: true });
  });

  it("validates target, type, size and SVG content", async () => {
    const root = await copyExample();
    const p = await open(root);
    await writeFile(
      join(root, "assets/evil.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    );
    await writeFile(
      join(root, "assets/linked.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="5"><image href="https://example.org/x.png"/></svg>',
    );
    await writeFile(join(root, "assets/notes.txt"), "hello");
    const png = "assets/icons/waypoint.png";
    expect(await codeOf(p.importAsset({ from: png, to: "maps/x.png" }))).toBe("ATLAS_ASSET_PATH_INVALID");
    expect(await codeOf(p.importAsset({ from: png, to: "assets/x.gif" }))).toBe("ATLAS_ASSET_PATH_INVALID");
    expect(await codeOf(p.importAsset({ from: "assets/notes.txt", to: "assets/n.png" }))).toBe(
      "ATLAS_ASSET_PATH_INVALID",
    );
    expect(await codeOf(p.importAsset({ from: "assets/missing.png" }))).toBe("ATLAS_ASSET_MISSING");
    expect(await codeOf(p.importAsset({ from: "assets", to: "assets/dir.png" }))).toBe("ATLAS_ASSET_MISSING");
    expect(await codeOf(p.importAsset({ from: png, to: "assets/big.png", maxBytes: 10 }))).toBe(
      "ATLAS_ARGUMENT_INVALID",
    );
    expect(await codeOf(p.importAsset({ from: "assets/evil.svg" }))).toBe("ATLAS_ASSET_PATH_INVALID");
    expect(await codeOf(p.importAsset(null as never))).toBe("ATLAS_ARGUMENT_INVALID");
    const linked = await p.importAsset({ from: "assets/linked.svg" });
    expect(linked).toMatchObject({ width: 10, height: 5 });
    expect(linked.warnings).toEqual(["external reference ignored when rendered: https://example.org/x.png"]);
    const ro = await open(root, { readOnly: true });
    expect(await codeOf(ro.importAsset({ from: png, to: "assets/ro.png" }))).toBe("ATLAS_ARGUMENT_INVALID");
  });
});

describe("exportBundle", () => {
  it("writes the same bundle as the checked-in example and protects existing exports", async () => {
    const root = await copyExample();
    const p = await open(root);
    const res = await p.exportBundle({ file: "exports/game.bundle.json", embedAssets: true });
    expect(res.written).toBe(true);
    const written = JSON.parse(await readFile(join(root, "exports/game.bundle.json"), "utf8"));
    const reference = JSON.parse(await readFile(join(example, "exports/neutral-archipelago.bundle.json"), "utf8"));
    delete reference.$schema;
    expect(written).toEqual(reference);
    expect(readBundle(written).ok).toBe(true);
    // Same content: no error, nothing written.
    expect((await p.exportBundle({ file: "exports/game.bundle.json", embedAssets: true })).written).toBe(false);
    expect(await codeOf(p.exportBundle({ file: "exports/game.bundle.json" }))).toBe("ATLAS_WRITE_WOULD_OVERWRITE");
    expect((await p.exportBundle({ file: "exports/game.bundle.json", overwrite: true })).written).toBe(true);
    expect((await p.exportBundle({ file: "exports/dry.bundle.json", dryRun: true })).written).toBe(false);
    await expect(stat(join(root, "exports/dry.bundle.json"))).rejects.toThrow();
    expect(await codeOf(p.exportBundle({ file: "maps/x.json" }))).toBe("ATLAS_PATH_OUTSIDE_PROJECT");
    expect(await codeOf(p.exportBundle({ file: "exports/../x.json" }))).toBe("ATLAS_PATH_OUTSIDE_PROJECT");
    expect(await codeOf(p.exportBundle({} as never))).toBe("ATLAS_ARGUMENT_INVALID");
    expect((await readJournal(join(root, ".atlas/journal.jsonl"))).map((e) => e.action)).toEqual(["export", "export"]);
  });

  it("fails with ATLAS_ASSET_MISSING when an embedded asset is missing", async () => {
    const root = await copyExample();
    const p = await open(root);
    await rm(join(root, "assets/harbor-town.svg"));
    expect(await codeOf(p.exportBundle({ file: "exports/x.json", embedAssets: true }))).toBe("ATLAS_ASSET_MISSING");
    const ro = await open(await copyExample(), { readOnly: true });
    expect(await codeOf(ro.exportBundle({ file: "exports/x.json" }))).toBe("ATLAS_ARGUMENT_INVALID");
  });
});

describe("image identification", () => {
  it("identifies PNG, JPEG, WebP and SVG by content", () => {
    expect(identifyImage(PNG_1x1)).toEqual({ format: "png", width: 1, height: 1 });
    const jpeg = Uint8Array.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x20, 0x00, 0x40, 0x03, 0, 0,
    ]);
    expect(identifyImage(jpeg)).toEqual({ format: "jpeg", width: 64, height: 32 });
    expect(identifyImage(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]))).toEqual({ format: "jpeg" });
    const riff = (chunk: string, body: number[]) =>
      Uint8Array.from([...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBP"), ...Buffer.from(chunk), ...body]);
    expect(identifyImage(riff("VP8X", [0, 0, 0, 0, 0, 0, 0, 0, 99, 0, 0, 49, 0, 0]))).toEqual({
      format: "webp",
      width: 100,
      height: 50,
    });
    // VP8L: 14 bits width-1, 14 bits height-1 after the signature byte.
    const bits = 9 | (19 << 14);
    expect(
      identifyImage(riff("VP8L", [0, 0, 0, 0, 0x2f, bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, bits >>> 24])),
    ).toEqual({
      format: "webp",
      width: 10,
      height: 20,
    });
    expect(identifyImage(riff("VP8 ", [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 30, 0, 40, 0]))).toEqual({
      format: "webp",
      width: 30,
      height: 40,
    });
    expect(identifyImage(riff("ALPH", []))).toEqual({ format: "webp" });
    const svg = (s: string) => identifyImage(Buffer.from(s));
    expect(svg('<?xml version="1.0"?>\n<!-- c --><svg viewBox="0 0 30 20"></svg>')).toEqual({
      format: "svg",
      width: 30,
      height: 20,
    });
    expect(svg('<svg width="12px" height="8" viewBox="0 0 30 20"/>')).toEqual({ format: "svg", width: 12, height: 8 });
    expect(svg("<svg></svg>")).toEqual({ format: "svg" });
    expect(svg("<html></html>")).toBeUndefined();
    expect(identifyImage(Uint8Array.from([0xc3, 0x28]))).toBeUndefined();
  });

  it("finds active content and external references in SVG", () => {
    expect(
      inspectSvg(
        '<svg onload="x()"><foreignObject/><a href="javascript:alert(1)"/><use href="#local"/><image href="data:image/png;base64,AA"/>' +
          '<style>@import "https://e.org/a.css"; .x{fill:url(#g);background:url(http://e.org/b.png)}</style><script/></svg>',
      ),
    ).toEqual({
      active: ["<foreignObject>", "<script>", "javascript: URL", "onload attribute"],
      external: ["http://e.org/b.png", "https://e.org/a.css", "javascript:alert(1)"],
    });
  });
});
