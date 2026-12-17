/**
 * @module scripts/lib/example-bundle
 * Loads the neutral example from disk and builds its canonical bundle with
 * embedded assets. The Atlas library is injected (dist in scripts, src in tests).
 * @since 0.1.0
 */
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

export function loadExampleState(dir) {
  const project = JSON.parse(readFileSync(join(dir, "atlas.project.json"), "utf8"));
  const maps = project.maps.map((m) => JSON.parse(readFileSync(join(dir, m.file), "utf8")));
  return { project, maps };
}

export function exampleBundleText(dir, lib) {
  const bundle = lib.createBundle(loadExampleState(dir), {
    embedAssets: (path) => (existsSync(join(dir, path)) ? new Uint8Array(readFileSync(join(dir, path))) : undefined),
  });
  return lib.serializeDocument("bundle", { $schema: "../../../schemas/bundle.schema.json", ...bundle });
}
