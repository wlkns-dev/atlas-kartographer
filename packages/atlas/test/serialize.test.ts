import { describe, expect, it } from "vitest";
import { canonicalize, printJson, serializeDocument } from "atlas-kartographer";
import { EXAMPLE_FILES, loadExample, mutable, readText } from "./helpers/examples.js";

describe("canonical serialization", () => {
  it("leaves the committed examples unchanged (they are canonical)", () => {
    for (const [kind, file] of [
      ["project", EXAMPLE_FILES.project],
      ["map", EXAMPLE_FILES.archipelago],
      ["map", EXAMPLE_FILES.harborTown],
      ["runtimeState", EXAMPLE_FILES.state],
    ] as const) {
      const text = readText(file);
      expect(serializeDocument(kind, JSON.parse(text)), file).toBe(text);
    }
  });

  it("is idempotent and independent of input order", () => {
    const { state } = loadExample();
    const shuffled = mutable(state.maps[0]);
    shuffled.objects.reverse();
    shuffled.areas.reverse();
    shuffled.layers.reverse();
    shuffled.regions.reverse();
    // Reverse key order of every object too.
    const reverseKeys = (v: unknown): unknown =>
      Array.isArray(v)
        ? v.map(reverseKeys)
        : v && typeof v === "object"
          ? Object.fromEntries(
              Object.entries(v)
                .reverse()
                .map(([k, x]) => [k, reverseKeys(x)]),
            )
          : v;
    const a = serializeDocument("map", state.maps[0]);
    const b = serializeDocument("map", reverseKeys(shuffled));
    expect(b).toBe(a);
    expect(serializeDocument("map", JSON.parse(a))).toBe(a);
  });

  it("sorts layers by order, then id; entities by id", () => {
    const out = canonicalize("map", {
      schemaVersion: 1,
      id: "m",
      name: "M",
      bounds: { x: 0, y: 0, width: 1, height: 1 },
      regions: [],
      layers: [
        { id: "b", name: "B", order: 1 },
        { id: "z", name: "Z", order: 0 },
        { id: "a", name: "A", order: 1 },
      ],
      objects: [],
      areas: [],
    }) as { layers: { id: string }[] };
    expect(out.layers.map((l) => l.id)).toEqual(["z", "a", "b"]);
  });

  it("orders keys by format, sorts metadata deeply and keeps unknown keys last", () => {
    const text = serializeDocument("project", {
      maps: [],
      name: "P",
      id: "p",
      zzz: { b: 1, a: 2 },
      metadata: { z: 1, a: { y: [3, { d: 1, c: 2 }], x: 0 } },
      schemaVersion: 1,
    });
    expect(Object.keys(JSON.parse(text))).toEqual(["schemaVersion", "id", "name", "maps", "metadata", "zzz"]);
    expect(text).toContain('"metadata": {\n    "a": {\n      "x": 0,\n      "y": [');
    expect(text).toContain('"zzz": {\n    "a": 2,\n    "b": 1\n  }');
  });

  it("prints numbers exactly, inline number arrays and no -0", () => {
    expect(printJson({ p: [0.1 + 0.2, -0, 1e21, 123456.789012345] })).toBe(
      '{\n  "p": [0.30000000000000004, 0, 1e+21, 123456.789012345]\n}\n',
    );
    expect(
      printJson({
        ring: [
          [0, 0],
          [1, 0],
        ],
      }),
    ).toBe('{\n  "ring": [\n    [0, 0],\n    [1, 0]\n  ]\n}\n');
    expect(printJson({ a: [], b: {}, c: null, d: 'x"y' })).toBe(
      '{\n  "a": [],\n  "b": {},\n  "c": null,\n  "d": "x\\"y"\n}\n',
    );
    expect(() => printJson([NaN])).toThrowError(/non-finite/);
    expect(serializeDocument("map", { schemaVersion: 1, bounds: { x: -0, y: 0, width: 1, height: 1 } })).toContain(
      '"x": 0',
    );
  });

  it("drops undefined values and leaves invalid shapes untouched instead of failing", () => {
    expect(JSON.parse(serializeDocument("project", { id: "p", description: undefined }))).toEqual({ id: "p" });
    // Wrong types are passed through (validation reports them, serialization must not crash).
    expect(() =>
      serializeDocument("map", { objects: "nope", regions: [1], areas: [{ geometry: { type: "Blob" } }] }),
    ).not.toThrow();
    expect(
      JSON.parse(serializeDocument("map", { objects: [{ id: "a", style: { b: 1, a: 2 } }] })).objects[0].style,
    ).toEqual({
      a: 2,
      b: 1,
    });
  });
});
