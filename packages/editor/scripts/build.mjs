/**
 * @module editor/scripts/build
 * Builds the editor with esbuild (Nachtrag ADR-0002): one self-contained
 * `dist/index.html` (script and styles inline, works offline) plus
 * `dist/editor.js` and `dist/editor.css` for hosting.
 *
 * Usage: `node scripts/build.mjs` (part of `npm run build`),
 *        `node scripts/build.mjs --serve [port]` (development server with rebuild on reload).
 * `bundleEditor` and `editorHtml` are also used by the browser tests.
 * @since 0.5.0
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, context } from "esbuild";

const pkgDir = fileURLToPath(new URL("..", import.meta.url));

const options = (minify) => ({
  entryPoints: [
    { in: join(pkgDir, "src/main.ts"), out: "editor" },
    { in: join(pkgDir, "src/editor.css"), out: "editor" },
  ],
  bundle: true,
  format: "iife",
  target: "es2022",
  platform: "browser",
  // Resolves atlas-kartographer to its sources (paths in tsconfig.json): no prior build needed.
  tsconfig: join(pkgDir, "tsconfig.json"),
  minify,
  legalComments: "inline",
  banner: { js: `/*! atlas-kartographer-editor ${version()} */` },
});

export function version() {
  return JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8")).version;
}

/** Builds script and styles in memory. */
export async function bundleEditor({ minify = true } = {}) {
  const r = await build({ ...options(minify), write: false, outdir: join(pkgDir, "dist") });
  const js = r.outputFiles.find((f) => f.path.endsWith(".js")).text;
  const css = r.outputFiles.find((f) => f.path.endsWith(".css")).text;
  if (/<\/script/i.test(js)) throw new Error("editor bundle contains '</script' and cannot be inlined");
  if (/<\/style/i.test(css)) throw new Error("editor styles contain '</style' and cannot be inlined");
  return { js, css };
}

/** Self-contained page with script and styles inline. */
export function editorHtml({ js, css }) {
  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="generator" content="atlas-kartographer-editor ${version()}">
<title>Atlas Editor</title>
<style>
${css}</style>
</head>
<body>
<div id="app"></div>
<script>
${js}</script>
</body>
</html>
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes("--serve")) {
    const port = Number(process.argv[process.argv.indexOf("--serve") + 1]) || 5180;
    const ctx = await context({ ...options(false), outdir: pkgDir, write: false });
    const { hosts, port: actual } = await ctx.serve({ servedir: pkgDir, port, host: "127.0.0.1" });
    console.log(`Atlas Editor: http://${hosts[0]}:${actual}/`);
  } else {
    const { js, css } = await bundleEditor();
    const dist = join(pkgDir, "dist");
    mkdirSync(dist, { recursive: true });
    writeFileSync(join(dist, "editor.js"), js);
    writeFileSync(join(dist, "editor.css"), css);
    writeFileSync(join(dist, "index.html"), editorHtml({ js, css }));
    console.log(`editor: dist/index.html (${Math.round((js.length + css.length) / 1024)} KB)`);
  }
}
