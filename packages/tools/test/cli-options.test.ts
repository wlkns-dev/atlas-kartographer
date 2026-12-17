import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { isAtlasError } from "atlas-kartographer";
import { EXIT, runCli, writeProjectFromBundle } from "../src/index.js";
import {
  parseBool,
  parseJsonArg,
  parseList,
  parseMeta,
  parseNumber,
  parsePoint,
  parsePointDistance,
  parseRect,
} from "../src/cli/parse.js";

const example = fileURLToPath(new URL("../../../examples/neutral-archipelago", import.meta.url));
const bundleText = () => readFile(join(example, "exports", "neutral-archipelago.bundle.json"), "utf8");
const temps: string[] = [];
afterEach(async () => {
  await Promise.all(temps.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});
async function tempDir(): Promise<string> {
  const d = await mkdtemp(join(tmpdir(), "atlas-015o-"));
  temps.push(d);
  return d;
}
async function copyExample(): Promise<string> {
  const d = await tempDir();
  await cp(example, d, { recursive: true });
  return d;
}
async function atlas(cwd: string, argv: string[], stdin?: string) {
  let out = "";
  let err = "";
  const code = await runCli(argv, {
    stdout: (s) => void (out += s),
    stderr: (s) => void (err += s),
    cwd,
    clock: () => new Date("2026-12-17T12:00:00.000Z"),
    ...(stdin === undefined ? {} : { stdin: () => Promise.resolve(stdin) }),
  });
  return { code, out, err };
}
const usageError = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return isAtlasError(e) ? e.code : "other";
  }
  return "none";
};

describe("cli value parsers", () => {
  it("parses points, rectangles, lists and numbers", () => {
    expect(parsePoint("1, 2")).toEqual([1, 2]);
    expect(usageError(() => parsePoint("1"))).toBe("ATLAS_ARGUMENT_INVALID");
    expect(usageError(() => parsePoint("1,"))).toBe("ATLAS_ARGUMENT_INVALID");
    expect(usageError(() => parsePoint("a,b"))).toBe("ATLAS_ARGUMENT_INVALID");
    expect(parseRect("0,0,10,5")).toEqual({ x: 0, y: 0, width: 10, height: 5 });
    expect(usageError(() => parseRect("0,0,0,5"))).toBe("ATLAS_ARGUMENT_INVALID");
    expect(parseList(undefined)).toBeUndefined();
    expect(parseList("a, b,,c")).toEqual(["a", "b", "c"]);
    expect(parseNumber("2.5", "n")).toBe(2.5);
    for (const bad of ["", "x", "2.5"])
      expect(usageError(() => parseNumber(bad, "n", { integer: true }))).not.toBe("none");
    expect(usageError(() => parseNumber("-1", "n", { min: 0 }))).toBe("ATLAS_ARGUMENT_INVALID");
    expect(parseBool("true", "b")).toBe(true);
    expect(parseBool("false", "b")).toBe(false);
    expect(usageError(() => parseBool("yes", "b"))).toBe("ATLAS_ARGUMENT_INVALID");
    expect(parsePointDistance("1,2:30", "d")).toEqual({ point: [1, 2], distance: 30 });
    expect(usageError(() => parsePointDistance("1,2", "d"))).toBe("ATLAS_ARGUMENT_INVALID");
    expect(parseMeta(["a=1", "b=text", 'c={"x":true}'])).toEqual({ a: 1, b: "text", c: { x: true } });
    expect(usageError(() => parseMeta(["=1"]))).toBe("ATLAS_ARGUMENT_INVALID");
  });

  it("reads JSON inline, from stdin or from a file", async () => {
    const d = await tempDir();
    await writeFile(join(d, "a.json"), "[1,2]");
    await writeFile(join(d, "bad.json"), "{nope");
    expect(await parseJsonArg('{"a":1}', "x", d)).toEqual({ a: 1 });
    expect(await parseJsonArg("a.json", "x", d)).toEqual([1, 2]);
    expect(await parseJsonArg("-", "x", d, () => Promise.resolve("[3]"))).toEqual([3]);
    const code = async (p: Promise<unknown>) =>
      p.then(
        () => "none",
        (e) => (isAtlasError(e) ? e.code : "other"),
      );
    expect(await code(parseJsonArg("-", "x", d))).toBe("ATLAS_ARGUMENT_INVALID");
    expect(await code(parseJsonArg("missing.json", "x", d))).toBe("ATLAS_ASSET_MISSING");
    expect(await code(parseJsonArg("bad.json", "x", d))).toBe("ATLAS_ARGUMENT_INVALID");
  });
});

describe("writeProjectFromBundle", () => {
  it("rejects invalid bundles before writing", async () => {
    const d = await tempDir();
    await expect(writeProjectFromBundle(d, "{ nope")).rejects.toMatchObject({ code: "ATLAS_SCHEMA_INVALID" });
    const bundle = JSON.parse(await bundleText());
    bundle.maps[0].objects[0].layer = "missing";
    await expect(writeProjectFromBundle(d, bundle)).rejects.toMatchObject({ code: "ATLAS_VALIDATION_FAILED" });
  });

  it("supports dry runs, skips identical files and journals writes", async () => {
    const d = await tempDir();
    const dry = await writeProjectFromBundle(d, await bundleText(), { dryRun: true });
    expect(dry.files.length).toBeGreaterThan(3);
    await expect(readFile(join(d, "atlas.project.json"))).rejects.toThrow();
    const first = await writeProjectFromBundle(d, await bundleText(), { clock: () => new Date(0) });
    expect(first.files).toEqual(dry.files);
    expect(await readFile(join(d, ".atlas", "journal.jsonl"), "utf8")).toContain("project.import");
    const again = await writeProjectFromBundle(d, await bundleText(), { overwrite: true });
    expect(again.files).toEqual([]);
    expect(again.revision).toBe(first.revision);
  });
});

describe("cli: more options", () => {
  it("covers placement, constraints and query filters", async () => {
    const p = await copyExample();
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"/>';
    await writeFile(join(p, "assets", "small.svg"), svg);
    const affine = await atlas(p, [
      "region",
      "create",
      "archipelago",
      "aff",
      "--image",
      "assets/small.svg",
      "--placement",
      "affine",
      "--matrix",
      "100,0,0,50,0,0",
    ]);
    expect(affine.code, affine.err).toBe(0);
    expect(
      (await atlas(p, ["region", "update", "archipelago", "aff", "--placement", "affine", "--matrix", "1,2"])).code,
    ).toBe(EXIT.usage);
    expect((await atlas(p, ["region", "update", "archipelago", "aff", "--placement", "warp"])).code).toBe(EXIT.usage);
    expect((await atlas(p, ["region", "update", "archipelago", "aff", "--placement", "points"])).code).toBe(EXIT.usage);
    const points = JSON.stringify([
      { image: [0, 0], world: [0, 0] },
      { image: [1, 0], world: [100, 0] },
      { image: [0, 1], world: [0, 50] },
    ]);
    const pts = await atlas(p, ["region", "update", "archipelago", "aff", "--placement", "points", "--points", points]);
    expect(pts.code, pts.err).toBe(0);
    expect((await atlas(p, ["region", "create", "archipelago", "nope", "--image", "assets/none.svg"])).code).toBe(
      EXIT.io,
    );
    expect((await atlas(p, ["region", "create", "archipelago", "bare", "--placement", "rect"])).code).toBe(EXIT.usage);
    const sized = await atlas(p, [
      "region",
      "create",
      "archipelago",
      "sized",
      "--image",
      "assets/small.svg",
      "--image-size",
      "200,100",
      "--bounds",
      "0,0,200,100",
    ]);
    expect(sized.code, sized.err).toBe(0);

    const constrained = await atlas(p, [
      "position",
      "random",
      "archipelago",
      "--seed",
      "abc",
      "--count",
      "2",
      "--in-region",
      "west",
      "--in-area-type",
      "land",
      "--not-in-area-type",
      "hazard",
      "--min-distance-objects",
      "20:settlement",
      "--min-distance",
      "0,0:10",
      "--max-distance",
      "200,200:400",
      "--min-spacing",
      "5",
      "--json",
    ]);
    expect(constrained.code, constrained.err).toBe(0);
    const validate = await atlas(p, [
      "position",
      "validate",
      "archipelago",
      "180,140",
      "--bounds",
      "0,0,500,600",
      "--in-area",
      "isle-north",
      "--not-in-area",
      "isle-east",
      "--min-distance-objects",
      "5",
    ]);
    expect(validate.code).toBe(EXIT.domain);
    expect(validate.out).toContain("minDistanceToObjects");

    for (const args of [
      ["--layer", "places", "--region", "west"],
      ["--in-area-type", "land", "--limit", "1"],
      ["--in-area", "isle-north"],
      ["--bbox", "0,0,500,600", "--text", "north"],
      ["--visible", "true"],
    ]) {
      const r = await atlas(p, ["object", "query", "archipelago", ...args, "--json"]);
      expect(r.code, `${args.join(" ")}: ${r.err}`).toBe(0);
    }
    expect((await atlas(p, ["object", "query", "archipelago", "--near", "1,1"])).code).toBe(EXIT.usage);
  });

  it("covers geometry inputs, polygons and errors of editing commands", async () => {
    const p = await copyExample();
    const line = JSON.stringify({
      type: "LineString",
      coordinates: [
        [0, 0],
        [10, 10],
      ],
    });
    const r = await atlas(p, ["object", "create", "archipelago", "--type", "path", "--name", "L", "--geometry", line]);
    expect(r.code, r.err).toBe(0);
    expect(
      (
        await atlas(p, [
          "object",
          "create",
          "archipelago",
          "--type",
          "path",
          "--name",
          "L",
          "--at",
          "1,1",
          "--geometry",
          line,
        ])
      ).code,
    ).toBe(EXIT.usage);
    expect((await atlas(p, ["object", "create", "nomap", "--type", "path", "--name", "L", "--at", "1,1"])).code).toBe(
      EXIT.domain,
    );
    const ring = await atlas(p, [
      "area",
      "create",
      "archipelago",
      "--type",
      "hazard",
      "--name",
      "Rocks",
      "--polygon",
      "[[0,0],[20,0],[20,20]]",
    ]);
    expect(ring.code, ring.err).toBe(0);
    expect(
      (await atlas(p, ["area", "create", "archipelago", "--type", "hazard", "--name", "X", "--polygon", "[]"])).code,
    ).toBe(EXIT.usage);
    expect(
      (await atlas(p, ["area", "update", "archipelago", "isle-north", "--polygon", "[[0,0],[5,0],[5,5]]"])).code,
    ).toBe(0);
    expect(
      (await atlas(p, ["object", "update", "archipelago", "eastport", "--at", "700,250", "--interactive", "false"]))
        .code,
    ).toBe(0);
    expect((await atlas(p, ["object", "update", "archipelago", "eastport", "--visible", "maybe"])).code).toBe(
      EXIT.usage,
    );
    expect((await atlas(p, ["apply", "-"], '{"operations":[]}')).code).toBe(0);
    expect((await atlas(p, ["apply", '{"nope":1}'])).code).toBe(EXIT.usage);
    expect((await atlas(p, ["map", "create", "Bad Id", "--name", "x"])).code).toBe(EXIT.usage);
  });

  it("covers preview variants and project init options", async () => {
    const p = await copyExample();
    for (const args of [
      ["--objects", "eastport,northhaven", "--ids", "--areas", "--diagnostics", "--layers", "places"],
      ["--bbox", "0,0,300,200", "--height", "200"],
    ]) {
      const r = await atlas(p, ["preview", "archipelago", "--format", "svg", ...args, "--json"]);
      expect(r.code, r.err).toBe(0);
    }
    expect((await atlas(p, ["preview", "archipelago", "--format", "gif"])).code).toBe(EXIT.usage);
    expect((await atlas(p, ["preview", "archipelago", "--state", "missing.json"])).code).toBe(EXIT.io);

    const d = await tempDir();
    const dry = await atlas(d, ["project", "init", "x", "--dry-run"]);
    expect(dry.out).toContain("would create");
    const named = await atlas(d, ["project", "init", "demo", "--template", "neutral", "--name", "My World"]);
    expect(named.code, named.err).toBe(0);
    expect(JSON.parse(await readFile(join(d, "demo", "atlas.project.json"), "utf8")).name).toBe("My World");
    expect((await atlas(d, ["project", "init", "1 Odd Name!"])).code).toBe(0);
    expect((await atlas(d, ["--json", "--log-level", "debug", "project", "inspect", "-p", join(d, "demo")])).code).toBe(
      0,
    );
    expect((await atlas(d, ["import", "missing.json"])).code).toBe(EXIT.io);
    expect((await atlas(d, ["import", "x.json", "--format", "zip"])).code).toBe(EXIT.usage);
  });
});
