import { cp, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { COMMANDS, EXIT, exitCodeOf, helpText, runCli } from "../src/index.js";

const example = fileURLToPath(new URL("../../../examples/neutral-archipelago", import.meta.url));
const template = fileURLToPath(new URL("../templates/neutral.bundle.json", import.meta.url));
const fixedClock = () => new Date("2026-12-17T12:00:00.000Z");
const temps: string[] = [];
afterEach(async () => {
  await Promise.all(temps.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

async function tempDir(): Promise<string> {
  const d = await mkdtemp(join(tmpdir(), "atlas-015-"));
  temps.push(d);
  return d;
}

async function copyExample(): Promise<string> {
  const d = await tempDir();
  await cp(example, d, { recursive: true });
  return d;
}

interface Run {
  code: number;
  out: string;
  err: string;
  json: () => { ok: boolean; result?: unknown; error?: { code: string; message: string }; [k: string]: unknown };
}

async function atlas(cwd: string, argv: string[], stdin?: string): Promise<Run> {
  let out = "";
  let err = "";
  const code = await runCli(argv, {
    stdout: (s) => void (out += s),
    stderr: (s) => void (err += s),
    cwd,
    clock: fixedClock,
    ...(stdin === undefined ? {} : { stdin: () => Promise.resolve(stdin) }),
  });
  return { code, out, err, json: () => JSON.parse(out) };
}

async function snapshot(root: string): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  const walk = async (dir: string, prefix: string) => {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      if (e.name === ".atlas") continue;
      const rel = prefix + e.name;
      if (e.isDirectory()) await walk(join(dir, e.name), `${rel}/`);
      else files[rel] = await readFile(join(dir, e.name), "utf8");
    }
  };
  await walk(root, "");
  return files;
}

const mapFile = async (root: string, id = "archipelago") =>
  JSON.parse(await readFile(join(root, "maps", `${id}.map.json`), "utf8")) as {
    objects: { id: string; name: string; geometry: unknown; metadata?: unknown; visible?: boolean }[];
    areas: { id: string }[];
    regions: { id: string; background?: { asset: string; width: number; height: number } }[];
  };

describe("cli: general", () => {
  it("prints help, version and command help", async () => {
    const d = await tempDir();
    const help = await atlas(d, ["--help"]);
    expect(help.code).toBe(EXIT.ok);
    for (const c of COMMANDS) expect(help.out).toContain(c.name);
    expect((await atlas(d, [])).out).toBe(help.out);
    expect(helpText()).toBe(help.out);
    expect((await atlas(d, ["--version"])).out).toMatch(/^\d+\.\d+\.\d+/);
    const sub = await atlas(d, ["object", "create", "--help"]);
    expect(sub.code).toBe(0);
    expect(sub.out).toContain("atlas object create");
    expect(sub.out).toContain("--type");
  });

  it("rejects unknown commands, options and wrong argument counts with exit 2", async () => {
    const d = await copyExample();
    const unknown = await atlas(d, ["frobnicate"]);
    expect(unknown.code).toBe(EXIT.usage);
    expect(unknown.err).toContain("frobnicate");
    expect((await atlas(d, ["map", "list", "--bogus"])).code).toBe(EXIT.usage);
    expect((await atlas(d, ["map", "list", "extra"])).code).toBe(EXIT.usage);
    expect((await atlas(d, ["object", "create", "archipelago", "--type", "waypoint", "--name", "x"])).code).toBe(
      EXIT.usage,
    );
    expect((await atlas(d, ["--log-level", "loud", "map", "list"])).code).toBe(EXIT.usage);
    const json = await atlas(d, ["map", "list", "--bogus", "--json"]);
    expect(json.json()).toMatchObject({ ok: false, error: { code: "ATLAS_ARGUMENT_INVALID" } });
  });

  it("maps error kinds to exit codes", () => {
    expect(exitCodeOf(new Error("boom"))).toBe(EXIT.internal);
    expect(exitCodeOf(Object.assign(new Error("x"), { code: "ENOENT", syscall: "open" }))).toBe(EXIT.io);
    expect(exitCodeOf("text")).toBe(EXIT.internal);
  });

  it("fails outside a project and on a broken project", async () => {
    const d = await tempDir();
    const none = await atlas(d, ["map", "list"]);
    expect(none.code).toBe(EXIT.usage);
    expect(none.err).toContain("atlas.project.json");
    const p = await copyExample();
    await writeFile(join(p, "maps", "archipelago.map.json"), "{ not json");
    const broken = await atlas(p, ["map", "list", "--json"]);
    expect(broken.code).toBe(EXIT.validation);
    expect(broken.json().ok).toBe(false);
  });

  it("finds the project upwards and with -p", async () => {
    const p = await copyExample();
    expect((await atlas(join(p, "maps"), ["map", "list"])).out).toContain("archipelago");
    const other = await tempDir();
    expect((await atlas(other, ["-p", p, "map", "list"])).out).toContain("harbor-town");
  });

  it("runs the self-test", async () => {
    const d = await tempDir();
    const r = await atlas(d, ["selftest", "--json"]);
    expect(r.code).toBe(0);
    expect(r.json()).toMatchObject({ ok: true, result: { ok: true } });
  });
});

describe("cli: project", () => {
  it("creates an empty project and refuses to overwrite it", async () => {
    const d = await tempDir();
    const r = await atlas(d, ["project", "init", "world", "--name", "World", "--json"]);
    expect(r.code).toBe(0);
    const project = JSON.parse(await readFile(join(d, "world", "atlas.project.json"), "utf8"));
    expect(project).toMatchObject({ id: "world", name: "World" });
    const again = await atlas(d, ["project", "init", "world"]);
    expect(again.code).toBe(EXIT.io);
    const inspect = await atlas(join(d, "world"), ["project", "inspect", "--json"]);
    expect(inspect.json()).toMatchObject({ ok: true, result: { id: "world", maps: [] } });
  });

  it("creates the neutral example and inspects it", async () => {
    const d = await tempDir();
    expect((await atlas(d, ["project", "init", "demo", "--template", "neutral"])).code).toBe(0);
    const root = join(d, "demo");
    expect((await stat(join(root, "assets", "archipelago-east.svg"))).isFile()).toBe(true);
    const inspect = await atlas(root, ["project", "inspect"]);
    expect(inspect.out).toContain("map archipelago: 5 objects, 5 areas");
    expect((await atlas(root, ["validate", "--strict"])).code).toBe(0);
    expect((await atlas(d, ["project", "init", "x", "--template", "fancy"])).code).toBe(EXIT.usage);
  });

  it("ships a template identical to the example bundle", async () => {
    const t = JSON.parse(await readFile(template, "utf8"));
    const b = JSON.parse(await readFile(join(example, "exports", "neutral-archipelago.bundle.json"), "utf8"));
    delete b.$schema;
    delete t.$schema;
    expect(t).toEqual(b);
  });
});

describe("cli: editing commands", () => {
  it("creates, updates, queries and deletes objects", async () => {
    const p = await copyExample();
    const created = await atlas(p, [
      "object",
      "create",
      "archipelago",
      "--type",
      "waypoint",
      "--name",
      "Buoy",
      "--at",
      "400,300",
      "--layer",
      "places",
      "--meta",
      "depth=12",
      "--json",
    ]);
    expect(created.code).toBe(0);
    const id = (created.json().result as { id: string }).id;
    expect(id).toMatch(/^waypoint-/);
    let map = await mapFile(p);
    expect(map.objects.find((o) => o.id === id)).toMatchObject({ name: "Buoy", metadata: { depth: 12 } });

    expect((await atlas(p, ["object", "update", "archipelago", id, "--name", "Bell", "--visible", "false"])).code).toBe(
      0,
    );
    map = await mapFile(p);
    expect(map.objects.find((o) => o.id === id)).toMatchObject({ name: "Bell", visible: false });

    const q = await atlas(p, ["object", "query", "archipelago", "--near", "400,300", "--radius", "60", "--json"]);
    const ids = (q.json().result as { id: string }[]).map((o) => o.id);
    expect(ids[0]).toBe(id);
    expect(ids).toContain("reef-buoy");
    const human = await atlas(p, ["object", "query", "archipelago", "--type", "settlement"]);
    expect(human.out.trim().split("\n")).toEqual(
      expect.arrayContaining([expect.stringContaining("eastport"), "3 object(s)"]),
    );

    expect((await atlas(p, ["object", "delete", "archipelago", id])).code).toBe(0);
    expect((await mapFile(p)).objects.some((o) => o.id === id)).toBe(false);
    const missing = await atlas(p, ["object", "delete", "archipelago", id]);
    expect(missing.code).toBe(EXIT.domain);
  });

  it("supports --dry-run without touching files", async () => {
    const p = await copyExample();
    const before = await snapshot(p);
    const r = await atlas(p, [
      "object",
      "create",
      "archipelago",
      "--type",
      "waypoint",
      "--name",
      "Ghost",
      "--at",
      "1,1",
      "--dry-run",
      "--json",
    ]);
    expect(r.code).toBe(0);
    expect(r.json()).toMatchObject({ ok: true });
    expect(await snapshot(p)).toEqual(before);
  });

  it("manages maps, areas and regions", async () => {
    const p = await copyExample();
    expect((await atlas(p, ["map", "create", "cave", "--name", "Cave", "--bounds", "0,0,200,100"])).code).toBe(0);
    expect((await stat(join(p, "maps", "cave.map.json"))).isFile()).toBe(true);
    expect((await atlas(p, ["map", "update", "cave", "--name", "Deep Cave"])).code).toBe(0);
    expect((await atlas(p, ["map", "list"])).out).toContain("Deep Cave");

    const poly = JSON.stringify({
      type: "Polygon",
      coordinates: [
        [
          [10, 10],
          [60, 10],
          [60, 60],
          [10, 10],
        ],
      ],
    });
    const area = await atlas(p, ["area", "create", "cave", "--type", "hazard", "--name", "Pit", "--polygon", poly]);
    expect(area.code, area.err).toBe(0);
    const viaStdin = await atlas(
      p,
      ["area", "create", "cave", "--type", "hazard", "--name", "Pit 2", "--polygon", "-", "--id", "pit-2"],
      poly,
    );
    expect(viaStdin.code, viaStdin.err).toBe(0);
    expect((await atlas(p, ["area", "update", "cave", "pit-2", "--name", "Pit B"])).code).toBe(0);
    expect((await atlas(p, ["area", "delete", "cave", "pit-2"])).code).toBe(0);
    expect((await mapFile(p, "cave")).areas).toHaveLength(1);

    expect((await atlas(p, ["region", "create", "cave", "inner", "--bounds", "0,0,100,100"])).code).toBe(0);
    expect((await atlas(p, ["region", "update", "cave", "inner", "--name", "Inner"])).code).toBe(0);
    expect((await atlas(p, ["region", "delete", "cave", "inner"])).code).toBe(0);
    expect((await atlas(p, ["map", "delete", "cave"])).code).toBe(0);
    await expect(stat(join(p, "maps", "cave.map.json"))).rejects.toThrow();
  });

  it("imports assets and uses them as region backgrounds", async () => {
    const p = await copyExample();
    const outside = await tempDir();
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200"/></svg>';
    await writeFile(join(outside, "cave.svg"), svg);
    const add = await atlas(p, ["asset", "add", join(outside, "cave.svg"), "--json"]);
    expect(add.code, add.err).toBe(0);
    expect(add.json().result).toMatchObject({ path: "assets/cave.svg", width: 320, height: 200 });
    expect((await atlas(p, ["asset", "add", join(outside, "cave.svg")])).out).toContain("unchanged");
    await writeFile(join(outside, "cave.svg"), svg.replace("<rect", "<circle"));
    expect((await atlas(p, ["asset", "add", join(outside, "cave.svg")])).code).toBe(EXIT.io);
    expect((await atlas(p, ["asset", "add", join(outside, "cave.svg"), "--yes"])).code).toBe(0);

    const r = await atlas(p, ["region", "create", "archipelago", "cave", "--image", "assets/cave.svg"]);
    expect(r.code, r.err).toBe(0);
    const region = (await mapFile(p)).regions.find((x) => x.id === "cave");
    expect(region?.background).toMatchObject({ asset: "assets/cave.svg", width: 320, height: 200 });

    const traversal = await atlas(p, ["region", "create", "archipelago", "evil", "--image", "../evil.svg"]);
    expect(traversal.code).toBe(EXIT.io);
  });

  it("applies operation batches atomically", async () => {
    const p = await copyExample();
    const ok = await atlas(p, ["apply", "operations/add-lighthouse.ops.json", "--json"]);
    expect(ok.code, ok.err).toBe(0);
    expect((await mapFile(p)).objects.some((o) => o.id === "west-light")).toBe(true);

    const before = await snapshot(p);
    const bad = [
      { op: "object.remove", map: "archipelago", id: "eastport" },
      { op: "object.remove", map: "archipelago", id: "nope" },
    ];
    const failed = await atlas(p, ["apply", JSON.stringify(bad), "--json"]);
    expect(failed.code).toBe(EXIT.domain);
    expect(failed.json()).toMatchObject({ ok: false });
    expect(await snapshot(p)).toEqual(before);

    const invalid = await atlas(p, ["apply", '[{"op":"object.teleport"}]']);
    expect(invalid.code).toBe(EXIT.usage);
  });
});

describe("cli: read-only commands", () => {
  it("converts coordinates", async () => {
    const p = await copyExample();
    const r = await atlas(p, [
      "coords",
      "archipelago",
      "--from",
      "world",
      "--to",
      "image",
      "--region",
      "east",
      "750,300",
    ]);
    expect(r.code, r.err).toBe(0);
    expect(r.out).toContain("0.5,0.5");
    const back = await atlas(p, [
      "coords",
      "archipelago",
      "--from",
      "pixel",
      "--to",
      "world",
      "--region",
      "east",
      "250,300",
      "--json",
    ]);
    expect(back.json().result).toEqual([{ input: [250, 300], output: [750, 300] }]);
    expect(
      (await atlas(p, ["coords", "archipelago", "--from", "x", "--to", "world", "--region", "east", "1,1"])).code,
    ).toBe(EXIT.usage);
  });

  it("validates and generates positions deterministically", async () => {
    const p = await copyExample();
    const good = await atlas(p, ["position", "validate", "archipelago", "760,250", "--in-area-type", "land"]);
    expect(good.code, good.err).toBe(0);
    const bad = await atlas(p, ["position", "validate", "archipelago", "5,5", "--in-area-type", "land", "--json"]);
    expect(bad.code).toBe(EXIT.domain);
    expect(bad.json()).toMatchObject({ ok: false, result: { valid: false } });

    const args = [
      "position",
      "random",
      "archipelago",
      "--seed",
      "7",
      "--count",
      "3",
      "--in-area-type",
      "land",
      "--json",
    ];
    const a = await atlas(p, args);
    const b = await atlas(p, args);
    expect(a.code, a.err).toBe(0);
    expect(a.out).toBe(b.out);
    expect((await atlas(p, [...args.slice(0, -1), "--seed", "8", "--json"])).out).not.toBe(a.out);
    const impossible = await atlas(p, [
      "position",
      "random",
      "archipelago",
      "--bounds",
      "0,0,10,10",
      "--in-area-type",
      "land",
      "--max-attempts",
      "20",
    ]);
    expect(impossible.code).toBe(EXIT.domain);
  });

  it("reports validation results", async () => {
    const p = await copyExample();
    const r = await atlas(p, ["validate", "--json"]);
    expect(r.code).toBe(0);
    expect(r.json()).toMatchObject({ ok: true });
    const map = await mapFile(p);
    (map.objects[0] as { layer?: string }).layer = "missing-layer";
    await writeFile(join(p, "maps", "archipelago.map.json"), JSON.stringify(map));
    const broken = await atlas(p, ["validate"]);
    expect(broken.code).toBe(EXIT.validation);
    expect(broken.out + broken.err).toContain("missing-layer");
  });

  it("renders previews and protects existing files", async () => {
    const p = await copyExample();
    const r = await atlas(p, ["preview", "archipelago", "--width", "400", "--grid", "--json"]);
    expect(r.code, r.err).toBe(0);
    const file = (r.json().result as { file: string }).file;
    expect(file).toMatch(/\.atlas\/previews\/archipelago-[0-9a-f]{12}\.png$/);
    const png = await readFile(file);
    expect(png.subarray(1, 4).toString()).toBe("PNG");

    const out = await tempDir();
    const svg = await atlas(p, ["preview", "archipelago", "--format", "svg", "-o", join(out, "a.svg")]);
    expect(svg.code, svg.err).toBe(0);
    expect(await readFile(join(out, "a.svg"), "utf8")).toContain("<svg");
    expect((await atlas(p, ["preview", "archipelago", "--format", "svg", "-o", join(out, "a.svg")])).code).toBe(
      EXIT.io,
    );
    expect((await atlas(p, ["preview", "archipelago", "--format", "svg", "-o", join(out, "a.svg"), "-y"])).code).toBe(
      0,
    );
    const state = await atlas(p, [
      "preview",
      "archipelago",
      "--state",
      "runtime/sample.state.json",
      "--region",
      "east",
      "--format",
      "svg",
      "--grid-step",
      "50",
      "-o",
      join(out, "b.svg"),
    ]);
    expect(state.code, state.err).toBe(0);
  });
});

describe("cli: exchange", () => {
  it("exports a bundle and re-imports it", async () => {
    const p = await copyExample();
    // The example ships a bundle already (with $schema): overwriting needs --yes.
    expect((await atlas(p, ["export", "--embed-assets"])).code).toBe(EXIT.io);
    const r = await atlas(p, ["export", "--embed-assets", "-y", "--json"]);
    expect(r.code, r.err).toBe(0);
    expect(r.out).toContain("neutral-archipelago.bundle.json");
    expect((await atlas(p, ["export", "--embed-assets"])).out).toContain("unchanged");
    const bundleFile = join(p, "exports", "neutral-archipelago.bundle.json");
    expect((await atlas(p, ["export", "-o", "../outside.json"])).code).toBe(EXIT.io);

    const target = join(await tempDir(), "copy");
    await mkdir(target);
    const imp = await atlas(target, ["import", bundleFile, "-p", target]);
    expect(imp.code, imp.err).toBe(0);
    const copied = await snapshot(target);
    const original = await snapshot(p);
    // Same content; $schema hints are editor helpers and not part of a bundle.
    const strip = (text: string | undefined) => {
      const { $schema, ...rest } = JSON.parse(text ?? "null") as Record<string, unknown>;
      void $schema;
      return rest;
    };
    for (const f of ["atlas.project.json", "maps/archipelago.map.json"])
      expect(strip(copied[f])).toEqual(strip(original[f]));
    expect(copied["assets/archipelago-east.svg"]).toBe(original["assets/archipelago-east.svg"]);
    expect((await atlas(target, ["import", bundleFile, "-p", target])).code).toBe(EXIT.io);
    expect((await atlas(target, ["import", bundleFile, "-p", target, "--yes"])).code).toBe(0);
  });

  it("exports a canonical project copy", async () => {
    const p = await copyExample();
    const r = await atlas(p, ["export", "--format", "project", "--json"]);
    expect(r.code, r.err).toBe(0);
    const dir = (r.json().result as { dir: string }).dir;
    expect((await atlas(join(p, dir), ["validate", "--strict"])).code).toBe(0);
    expect((await atlas(p, ["export", "--format", "zip"])).code).toBe(EXIT.usage);
  });
});
