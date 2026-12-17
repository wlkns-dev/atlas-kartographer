import { describe, expect, it } from "vitest";
import { MIGRATIONS, migrateDocument, readDocument, type AtlasError, type MigrationRegistry } from "atlas-kartographer";
import { EXAMPLE_FILES, readText } from "./helpers/examples.js";

const codeOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as AtlasError).code;
  }
  return undefined;
};

describe("migrateDocument", () => {
  it("passes current documents through as a copy", () => {
    const doc = { schemaVersion: 1, id: "x" };
    const r = migrateDocument("project", doc);
    expect(r).toEqual({ value: doc, from: 1, to: 1 });
    expect(r.value).not.toBe(doc);
    expect(MIGRATIONS).toEqual({});
  });

  it("applies a chain of steps in order without touching the input", () => {
    const registry: MigrationRegistry = {
      map: {
        1: (d) => ({ ...d, renamed: d.old, old: undefined }),
        2: (d) => ({ ...d, added: true }),
      },
    };
    const input = { schemaVersion: 1, old: "v" };
    const r = migrateDocument("map", input, registry, 3);
    expect(r.value).toEqual({ schemaVersion: 3, renamed: "v", old: undefined, added: true });
    expect(r.from).toBe(1);
    expect(input).toEqual({ schemaVersion: 1, old: "v" });
  });

  it("fails clearly for unsupported or invalid versions", () => {
    expect(codeOf(() => migrateDocument("map", { schemaVersion: 2 }))).toBe("ATLAS_SCHEMA_VERSION_UNSUPPORTED");
    expect(codeOf(() => migrateDocument("map", { schemaVersion: 1 }, {}, 2))).toBe("ATLAS_SCHEMA_VERSION_UNSUPPORTED");
    expect(codeOf(() => migrateDocument("map", {}))).toBe("ATLAS_SCHEMA_INVALID");
    expect(codeOf(() => migrateDocument("map", { schemaVersion: 0.5 }))).toBe("ATLAS_SCHEMA_INVALID");
    expect(codeOf(() => migrateDocument("map", []))).toBe("ATLAS_SCHEMA_INVALID");
  });
});

describe("readDocument", () => {
  it("reads valid text", () => {
    const r = readDocument("map", readText(EXAMPLE_FILES.archipelago));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.id).toBe("archipelago");
  });

  it("reports invalid JSON, versions and structure as diagnostics", () => {
    const bad = readDocument("map", "{ nope", { file: "maps/x.map.json" });
    expect(bad).toMatchObject({
      ok: false,
      diagnostics: [{ code: "ATLAS_SCHEMA_INVALID", file: "maps/x.map.json", path: "" }],
    });
    expect(readDocument("project", { schemaVersion: 9 }).diagnostics[0]).toMatchObject({
      code: "ATLAS_SCHEMA_VERSION_UNSUPPORTED",
      path: "/schemaVersion",
      hint: "Update Atlas to read this file.",
    });
    expect(readDocument("runtimeState", { schemaVersion: 1 }).ok).toBe(false);
  });
});
