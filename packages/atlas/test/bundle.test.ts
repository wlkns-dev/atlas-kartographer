import { describe, expect, it } from "vitest";
import {
  collectAssetPaths,
  createBundle,
  decodeBase64,
  encodeBase64,
  fromDataUri,
  mediaTypeOf,
  readBundle,
  serializeDocument,
  toDataUri,
  createSeededRandom,
} from "atlas-kartographer";
import { loadExample, mutable } from "./helpers/examples.js";

const bytes = (s: string) => new TextEncoder().encode(s);
const resolverFor = (paths: string[]) => (p: string) => (paths.includes(p) ? bytes(`<${p}>`) : undefined);
const thrown = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e as { code: string; details?: Record<string, unknown> };
  }
  throw new Error("expected an exception");
};

describe("base64 and data URIs", () => {
  it("encodes like Node's Buffer for every length and byte value", () => {
    const r = createSeededRandom("b64");
    for (let n = 0; n < 70; n++) {
      const data = Uint8Array.from({ length: n }, () => r.nextUint32() & 255);
      const expected = Buffer.from(data).toString("base64");
      expect(encodeBase64(data)).toBe(expected);
      expect([...decodeBase64(expected)]).toEqual([...data]);
    }
  });

  it("round-trips data URIs", () => {
    const uri = toDataUri("assets/a.PNG", Uint8Array.of(1, 2, 3, 250));
    expect(uri).toBe("data:image/png;base64,AQID+g==");
    expect(fromDataUri(uri)).toEqual({ mediaType: "image/png", bytes: Uint8Array.of(1, 2, 3, 250) });
  });

  it.each(["nope", "data:image/png;base64,AQI", "data:image/png,AQID"])("rejects %s", (uri) => {
    expect(thrown(() => fromDataUri(uri)).code).toBe("ATLAS_ARGUMENT_INVALID");
  });

  it("rejects invalid base64 characters", () => {
    expect(thrown(() => decodeBase64("AB!D")).code).toBe("ATLAS_ARGUMENT_INVALID");
  });

  it("knows the supported media types", () => {
    expect(mediaTypeOf("x.svg")).toBe("image/svg+xml");
    expect(mediaTypeOf("x.jpeg")).toBe("image/jpeg");
    expect(mediaTypeOf("a/b.webp")).toBe("image/webp");
    expect(thrown(() => mediaTypeOf("x.html")).code).toBe("ATLAS_ASSET_PATH_INVALID");
    expect(thrown(() => mediaTypeOf("noext")).code).toBe("ATLAS_ASSET_PATH_INVALID");
  });
});

describe("collectAssetPaths", () => {
  it("finds backgrounds and icons in styles, types, objects, areas and states", () => {
    const s = mutable(loadExample().state);
    s.project.areaTypes[0].style = { marker: { icon: "assets/area-type.png" } };
    s.project.objectTypes[0].style = { marker: { icon: "assets/object-type.png" } };
    s.maps[0].objects[0].style = { states: { current: { marker: { icon: "assets/state.png" } } } };
    s.maps[0].areas[0].style = { marker: { icon: "assets/area.png" } };
    expect(collectAssetPaths(s)).toEqual([
      "assets/archipelago-east.svg",
      "assets/archipelago-west.svg",
      "assets/area-type.png",
      "assets/area.png",
      "assets/harbor-town.svg",
      "assets/icons/waypoint.png",
      "assets/object-type.png",
      "assets/state.png",
    ]);
  });
});

describe("createBundle", () => {
  const { state } = loadExample();
  const all = collectAssetPaths(state);

  it("bundles project and maps without $schema and without assets by default", () => {
    const b = createBundle(state);
    expect(b).toMatchObject({ schemaVersion: 1, format: "atlas-bundle" });
    expect(b.assets).toBeUndefined();
    expect(b.project).not.toHaveProperty("$schema");
    expect(b.maps.every((m) => !("$schema" in m))).toBe(true);
    expect(b.maps).toHaveLength(2);
  });

  it("embeds every referenced asset", () => {
    const b = createBundle(state, { embedAssets: resolverFor(all) });
    expect(Object.keys(b.assets!)).toEqual(all);
    expect(new TextDecoder().decode(fromDataUri(b.assets!["assets/harbor-town.svg"]!).bytes)).toBe(
      "<assets/harbor-town.svg>",
    );
  });

  it("lists all missing assets", () => {
    const e = thrown(() => createBundle(state, { embedAssets: resolverFor(all.slice(1)) }));
    expect(e.code).toBe("ATLAS_ASSET_MISSING");
    expect(e.details).toEqual({ missing: [all[0]] });
  });

  it("refuses invalid projects unless validation is disabled", () => {
    const broken = mutable(state);
    broken.maps[0].objects[0].type = "unicorn";
    const e = thrown(() => createBundle(broken));
    expect(e.code).toBe("ATLAS_VALIDATION_FAILED");
    expect(createBundle(broken, { validate: false }).maps).toHaveLength(2);
  });

  it("serializes canonically and independently of input order", () => {
    const shuffled = mutable(state);
    shuffled.maps.reverse();
    const a = serializeDocument("bundle", createBundle(state));
    expect(serializeDocument("bundle", createBundle(shuffled))).toBe(a);
  });
});

describe("readBundle", () => {
  const { state } = loadExample();
  const all = collectAssetPaths(state);

  it("reads a bundle back into a project state", () => {
    const text = serializeDocument("bundle", createBundle(state, { embedAssets: resolverFor(all) }));
    const r = readBundle(text);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.diagnostics).toEqual([]);
    expect(r.state.maps.map((m) => m.id)).toEqual(["archipelago", "harbor-town"]);
    expect(Object.keys(r.assets)).toEqual(all);
  });

  it("without embedded assets has no asset map and no asset checks", () => {
    const r = readBundle(createBundle(state));
    expect(r.ok && r.assets).toEqual({});
    expect(r.ok && r.diagnostics).toEqual([]);
  });

  it("reports referenced assets missing from the embedded set", () => {
    const b = mutable(createBundle(state, { embedAssets: resolverFor(all) }));
    delete b.assets["assets/icons/waypoint.png"];
    const r = readBundle(b, { file: "x.bundle.json" });
    expect(r.ok).toBe(true);
    expect(r.ok && r.diagnostics).toEqual([
      expect.objectContaining({ code: "ATLAS_ASSET_MISSING", file: "x.bundle.json", severity: "error" }),
    ]);
  });

  it("fails on bad JSON and structural errors without throwing", () => {
    expect(readBundle("{").ok).toBe(false);
    const r = readBundle({ schemaVersion: 1, format: "atlas-bundel", project: {}, maps: [] });
    expect(r.ok).toBe(false);
    expect(r.diagnostics.some((d) => d.path === "/format")).toBe(true);
  });
});
