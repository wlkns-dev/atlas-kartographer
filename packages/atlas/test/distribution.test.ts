/**
 * Browser build (ADR-0012): single file, global `Atlas`, size budget,
 * safe for inline embedding, usable without a DOM until a view is created.
 */
import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import { beforeAll, describe, expect, it } from "vitest";
import {
  bundleBrowser,
  bundleProblems,
  describeFile,
  packageVersion,
  SIZE_BUDGET_GZIP,
} from "../scripts/browser-build.mjs";

let built: { version: string; code: string; min: string };
beforeAll(async () => {
  built = await bundleBrowser();
}, 60_000);

describe("browser build", () => {
  it("stays within the size budget", () => {
    expect(describeFile(built.min).gzip).toBeLessThanOrEqual(SIZE_BUDGET_GZIP);
  });

  it("can be inlined: no </script, no dynamic import, no worker", () => {
    expect(bundleProblems(built.code)).toEqual([]);
    expect(bundleProblems(built.min)).toEqual([]);
    expect(bundleProblems("x = '</SCRIPT>'; import('a'); new Worker('w.js')")).toEqual([
      "contains '</script' and cannot be inlined",
      "contains a dynamic import()",
      "starts a Worker",
    ]);
  });

  it("carries the package version in a banner", () => {
    expect(built.version).toBe(packageVersion());
    for (const code of [built.code, built.min])
      expect(code.startsWith(`/*! atlas-kartographer ${built.version} */`)).toBe(true);
  });

  it.each(["code", "min"] as const)("%s defines the global Atlas with library and renderer", (variant) => {
    const ctx: Record<string, unknown> = {};
    runInNewContext(built[variant], ctx);
    const Atlas = ctx.Atlas as Record<string, unknown> & {
      selfTest(): { ok: boolean };
      ATLAS_VERSION: string;
      renderer: Record<string, unknown>;
    };
    expect(Atlas.ATLAS_VERSION).toBe(built.version);
    expect(Atlas.selfTest().ok).toBe(true);
    for (const name of ["applyOperations", "createSeededRandom", "readBundle", "validateProject"]) {
      expect(typeof Atlas[name], name).toBe("function");
    }
    for (const name of ["buildScene", "createMapView", "hitTest"])
      expect(typeof Atlas.renderer[name], name).toBe("function");
  });

  it("describes files with size, gzip size and SHA-256", () => {
    const d = describeFile("hello");
    expect(d.bytes).toBe(5);
    expect(d.sha256).toBe(createHash("sha256").update("hello").digest("hex"));
    expect(d.gzip).toBeGreaterThan(0);
  });
});
