/**
 * The neutral example's images and bundle are generated from its data
 * (`npm run schemas`). These tests fail if the committed files are stale.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as atlas from "atlas-kartographer";
import { generateExampleAssets } from "../scripts/lib/example-assets.mjs";
import { exampleBundleText, loadExampleState } from "../scripts/lib/example-bundle.mjs";
import { renderDemo } from "../scripts/lib/demo.mjs";

const dir = fileURLToPath(new URL("../examples/neutral-archipelago/", import.meta.url));

describe("neutral-archipelago", () => {
  const state = loadExampleState(dir);

  it("is valid including all asset files", () => {
    expect(atlas.validateProject(state, { assetExists: (p) => existsSync(join(dir, p)) })).toEqual([]);
  });

  it("images are up to date with the map data (run `npm run schemas`)", () => {
    const generated = generateExampleAssets(state, atlas) as Record<string, Uint8Array>;
    expect(Object.keys(generated).sort()).toEqual(atlas.collectAssetPaths(state));
    for (const [path, bytes] of Object.entries(generated)) {
      expect(Buffer.compare(readFileSync(join(dir, path)), Buffer.from(bytes)), path).toBe(0);
    }
  });

  it("the PNG icon is a well-formed PNG", () => {
    const png = readFileSync(join(dir, "assets/icons/waypoint.png"));
    expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(png.readUInt32BE(16)).toBe(32); // IHDR width
    expect(png.subarray(png.length - 8, png.length - 4).toString("latin1")).toBe("IEND");
  });

  it("the committed bundle is up to date and reads back losslessly", () => {
    const file = join(dir, "exports/neutral-archipelago.bundle.json");
    const text = readFileSync(file, "utf8");
    expect(text).toBe(exampleBundleText(dir, atlas));
    const r = atlas.readBundle(text);
    expect(r.ok && r.diagnostics).toEqual([]);
    if (!r.ok) return;
    for (const [path, uri] of Object.entries(r.assets)) {
      expect(Buffer.compare(readFileSync(join(dir, path)), Buffer.from(atlas.fromDataUri(uri).bytes)), path).toBe(0);
    }
    expect(atlas.computeRevision(r.state)).toBe(atlas.computeRevision(state));
  });

  it("the offline demo page is up to date (run `npm run schemas`)", () => {
    const expected = renderDemo({
      atlas: { src: "../../packages/atlas/dist/atlas.iife.js" },
      bundle: readFileSync(join(dir, "exports/neutral-archipelago.bundle.json"), "utf8"),
    });
    expect(readFileSync(join(dir, "demo.html"), "utf8")).toBe(expected);
    expect(() => renderDemo({ atlas: { inline: "x='</script>'" }, bundle: "{}" })).toThrow(/script/);
  });
});
