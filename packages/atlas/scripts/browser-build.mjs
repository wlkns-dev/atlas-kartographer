/**
 * @module scripts/browser-build
 * Single-file browser build (ADR-0012): `dist/atlas.iife.js` and
 * `dist/atlas.iife.min.js` with the global `Atlas`, plus `dist/manifest.json`
 * (version, size, gzip size and SHA-256 of each file) and a self-contained
 * offline demo `dist/demo/neutral-archipelago.html`.
 *
 * Checks (the build fails otherwise): size budget of the minified file
 * (≤ 60 KB gzip), no `</script` (inline embedding), no dynamic import,
 * no Worker.
 *
 * Usage: `node scripts/browser-build.mjs` (part of `npm run build`).
 * The functions are also used by tests with `write: false`.
 * @since 0.1.0
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";

const pkgDir = fileURLToPath(new URL("..", import.meta.url));
export const SIZE_BUDGET_GZIP = 60 * 1024;

export function packageVersion() {
  return JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8")).version;
}

/** Builds both IIFE variants in memory. */
export async function bundleBrowser() {
  const version = packageVersion();
  const common = {
    entryPoints: [join(pkgDir, "src/browser.ts")],
    bundle: true,
    write: false,
    format: "iife",
    globalName: "Atlas",
    target: "es2020",
    platform: "browser",
    banner: { js: `/*! atlas-kartographer ${version} */` },
    legalComments: "inline",
  };
  const [plain, min] = await Promise.all([build(common), build({ ...common, minify: true })]);
  return { version, code: plain.outputFiles[0].text, min: min.outputFiles[0].text };
}

/** Problems that make a bundle unfit for inline embedding (ADR-0012). */
export function bundleProblems(code) {
  const problems = [];
  if (/<\/script/i.test(code)) problems.push("contains '</script' and cannot be inlined");
  if (/\bimport\s*\(/.test(code)) problems.push("contains a dynamic import()");
  if (/\bnew\s+Worker\s*\(/.test(code)) problems.push("starts a Worker");
  return problems;
}

export function describeFile(text) {
  const bytes = Buffer.from(text, "utf8");
  return {
    bytes: bytes.length,
    gzip: gzipSync(bytes, { level: 9 }).length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}

async function main() {
  const { version, code, min } = await bundleBrowser();
  const problems = [...bundleProblems(code), ...bundleProblems(min)];
  const files = { "atlas.iife.js": code, "atlas.iife.min.js": min };
  const manifest = { name: "atlas-kartographer", version, global: "Atlas", files: {} };
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(pkgDir, "dist", name), text);
    manifest.files[name] = describeFile(text);
  }
  writeFileSync(join(pkgDir, "dist", "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

  // Self-contained offline demo (library and data inlined).
  const { renderDemo, readExampleBundle } = await import("../../../scripts/lib/demo.mjs");
  const demo = renderDemo({ atlas: { inline: min }, bundle: readExampleBundle() });
  const demoFile = join(pkgDir, "dist", "demo", "neutral-archipelago.html");
  mkdirSync(dirname(demoFile), { recursive: true });
  writeFileSync(demoFile, demo);
  // Self-contained integration example for Gold & Gischt (ATLAS-023).
  const { renderIntegration, readAdapter, readKaribikBundle } = await import("../../../scripts/lib/integration.mjs");
  writeFileSync(
    join(pkgDir, "dist", "demo", "karibik-integration.html"),
    renderIntegration({ atlas: { inline: min }, adapter: readAdapter(), bundle: readKaribikBundle() }),
  );

  const gz = manifest.files["atlas.iife.min.js"].gzip;
  const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
  console.log(
    `atlas.iife.min.js: ${kb(manifest.files["atlas.iife.min.js"].bytes)}, gzip ${kb(gz)} (budget ${kb(SIZE_BUDGET_GZIP)})`,
  );
  if (gz > SIZE_BUDGET_GZIP) problems.push(`gzip size ${kb(gz)} exceeds the budget of ${kb(SIZE_BUDGET_GZIP)}`);
  if (problems.length) {
    console.error(`browser build failed:\n- ${problems.join("\n- ")}`);
    process.exit(1);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
