/**
 * @module scripts/sync-data
 * Regenerates schemas/*.schema.json from the core format definitions and
 * rewrites example documents in canonical form. Requires a prior build of
 * atlas-kartographer (`npm run schemas` does both).
 * Tests (test/contract.test.ts) fail if the committed files are out of date.
 * @since 0.1.0
 */
import { readFileSync, readdirSync, statSync, writeFileSync, rmSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import * as atlas from "../packages/atlas/dist/esm/index.js";
import { generateExampleAssets } from "./lib/example-assets.mjs";
import { exampleBundleText, loadExampleState } from "./lib/example-bundle.mjs";
import { renderDemo } from "./lib/demo.mjs";
import { guideModule } from "./lib/agent-guide.mjs";
import { generateKaribikAssets } from "./lib/karibik-assets.mjs";
import { readAdapter, readKaribikBundle, renderIntegration } from "./lib/integration.mjs";
import {
  generateJsonSchemas,
  generateOperationsSchema,
  OPERATIONS_SCHEMA_FILE,
  printJson,
  serializeDocument,
} from "../packages/atlas/dist/esm/index.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const walk = (dir) =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
const kindOf = (file) =>
  file.endsWith(".project.json")
    ? "project"
    : file.endsWith(".map.json")
      ? "map"
      : file.endsWith(".state.json")
        ? "runtimeState"
        : file.endsWith(".bundle.json")
          ? "bundle"
          : null;

const schemas = { ...generateJsonSchemas(), [OPERATIONS_SCHEMA_FILE.file]: generateOperationsSchema() };
for (const [file, schema] of Object.entries(schemas)) {
  writeFileSync(join(root, "schemas", file), printJson(schema));
  console.log(`schema   ${file}`);
}
const legacy = join(root, "schemas", "common.schema.json");
if (existsSync(legacy)) rmSync(legacy);

for (const file of walk(join(root, "examples"))) {
  const kind = kindOf(file);
  if (!kind) continue;
  const text = readFileSync(file, "utf8");
  const canonical = serializeDocument(kind, JSON.parse(text));
  if (canonical !== text) {
    writeFileSync(file, canonical);
    console.log(`rewrote  ${relative(root, file)}`);
  }
}

// Example images are derived from the map data; the bundle embeds them.
const example = join(root, "examples", "neutral-archipelago");
const writeIfChanged = (file, bytes) => {
  const old = existsSync(file) ? readFileSync(file) : null;
  if (old && Buffer.compare(old, Buffer.from(bytes)) === 0) return;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, bytes);
  console.log(`wrote    ${relative(root, file)}`);
};
for (const [path, bytes] of Object.entries(generateExampleAssets(loadExampleState(example), atlas))) {
  writeIfChanged(join(example, path), bytes);
}
writeIfChanged(join(example, "exports", "neutral-archipelago.bundle.json"), exampleBundleText(example, atlas));
// Karibik reference (ATLAS-021): placeholder charts from the land areas, bundle with embedded images.
const karibik = join(root, "examples", "karibik");
{
  const ops = JSON.parse(readFileSync(join(karibik, "operations", "inseln-ost.ops.json"), "utf8")).operations;
  for (const [path, bytes] of Object.entries(generateKaribikAssets(loadExampleState(karibik), ops, atlas))) {
    writeIfChanged(join(karibik, path), bytes);
  }
  writeIfChanged(join(karibik, "exports", "karibik.bundle.json"), exampleBundleText(karibik, atlas));
}
// Integration example for Gold & Gischt (ATLAS-023), referencing the browser build.
writeIfChanged(
  join(root, "examples", "integration", "index.html"),
  renderIntegration({
    atlas: { src: "../../packages/atlas/dist/atlas.iife.min.js" },
    adapter: readAdapter(),
    bundle: readKaribikBundle(),
  }),
);
// Template for `atlas project init --template neutral` (tools package) and the editor example, without $schema.
{
  const bundle = JSON.parse(readFileSync(join(example, "exports", "neutral-archipelago.bundle.json"), "utf8"));
  delete bundle.$schema;
  const text = atlas.serializeDocument("bundle", bundle);
  writeIfChanged(join(root, "packages", "tools", "templates", "neutral.bundle.json"), text);
  // Built into the editor ("Beispiel" button).
  writeIfChanged(join(root, "packages", "editor", "src", "examples", "neutral-archipelago.bundle.json"), text);
}
// Offline demo referencing the browser build (run `npm run build` before opening it).
writeIfChanged(
  join(example, "demo.html"),
  renderDemo({
    atlas: { src: "../../packages/atlas/dist/atlas.iife.js" },
    bundle: readFileSync(join(example, "exports", "neutral-archipelago.bundle.json"), "utf8"),
  }),
);
// atlas://guide of the MCP server = the agent skill (ATLAS-020).
writeIfChanged(
  join(root, "packages", "tools", "src", "mcp", "guide.ts"),
  guideModule(readFileSync(join(root, "docs", "mcp", "SKILL.md"), "utf8")),
);
