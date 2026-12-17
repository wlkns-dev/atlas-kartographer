/**
 * Keeps versions and documented contracts in sync with the code.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ATLAS_ERROR_CODES, ATLAS_VERSION, DIAGNOSTIC_ONLY_CODES } from "atlas-kartographer";

const root = fileURLToPath(new URL("..", import.meta.url));
const json = (p: string) => JSON.parse(readFileSync(root + p, "utf8")) as Record<string, unknown>;

describe("versions", () => {
  it("ATLAS_VERSION matches all package versions", () => {
    for (const p of [
      "package.json",
      "packages/atlas/package.json",
      "packages/tools/package.json",
      "packages/editor/package.json",
    ]) {
      expect(json(p).version, p).toBe(ATLAS_VERSION);
    }
  });

  it("workspace packages depend on the current atlas version", () => {
    for (const p of ["packages/tools/package.json", "packages/editor/package.json"]) {
      const deps = json(p).dependencies as Record<string, string>;
      expect(deps["atlas-kartographer"], p).toBe(ATLAS_VERSION);
    }
  });
});

describe("documented error catalogue", () => {
  it("API.md lists exactly the error and diagnostic codes defined in the core", () => {
    const api = readFileSync(root + "API.md", "utf8");
    const section = api.slice(api.indexOf("## Fehlercode-Katalog"));
    const documented = [...section.matchAll(/`(ATLAS_[A-Z_]+)`/g)].map((m) => m[1]);
    expect(new Set(documented)).toEqual(new Set([...ATLAS_ERROR_CODES, ...DIAGNOSTIC_ONLY_CODES]));
  });
});
