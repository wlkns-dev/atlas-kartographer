/**
 * Architecture test (ADR-0003, ADR-0010, ADR-0011): checks import directions
 * between library layers and bans non-deterministic or console APIs.
 * Complements the ESLint rules so violations fail even without linting.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const atlasSrc = join(root, "packages/atlas/src");
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith(".ts") ? [p] : [];
  });
const stripComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
/** Static `import … from`, `export … from`, side-effect `import "x"` and dynamic `import("x")`. */
const importsOf = (file: string): string[] =>
  [
    ...stripComments(readFileSync(file, "utf8")).matchAll(
      /(?:import|export)[^"';]*?from\s*["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)|import\s+["']([^"']+)["']/g,
    ),
  ].map((m) => (m[1] ?? m[2] ?? m[3])!);

type Layer = "core" | "runtime" | "ops" | "renderer" | "root";
const ALLOWED: Record<Layer, Layer[]> = {
  core: ["core"],
  runtime: ["core", "runtime"],
  ops: ["core", "runtime", "ops"],
  renderer: ["core", "runtime", "renderer"],
  root: ["core", "runtime", "ops", "renderer", "root"],
};
const layerOf = (file: string): Layer => {
  const first = relative(atlasSrc, file).split(sep)[0]!;
  return (["core", "runtime", "ops", "renderer"] as string[]).includes(first) ? (first as Layer) : "root";
};

describe("library layering", () => {
  const files = walk(atlasSrc);

  it("finds source files", () => expect(files.length).toBeGreaterThan(0));

  it.each(files.map((f) => [relative(root, f), f]))("%s respects allowed import directions", (_name, file) => {
    const from = layerOf(file);
    for (const spec of importsOf(file)) {
      expect(spec.startsWith("node:"), `${spec} is a Node import`).toBe(false);
      if (!spec.startsWith(".")) {
        throw new Error(`external import '${spec}' in library (core has zero dependencies, ADR-0002)`);
      }
      const to = layerOf(join(file, "..", spec));
      expect(ALLOWED[from], `${from} → ${to} via '${spec}'`).toContain(to);
    }
  });

  it.each(files.map((f) => [relative(root, f), f]))("%s uses no Math.random/Date.now/console/timers", (_n, file) => {
    const code = stripComments(readFileSync(file, "utf8"));
    expect(code).not.toMatch(/\bMath\.random\s*\(|\bDate\.now\s*\(|\bconsole\.|\bset(?:Timeout|Interval)\s*\(/);
  });
});

describe("consumers use public entry points only", () => {
  for (const pkg of ["tools", "editor"]) {
    const dir = join(root, "packages", pkg, "src");
    const files = existsSync(dir) ? walk(dir) : [];
    it.each(files.map((f) => [relative(root, f), f]))("%s", (_n, file) => {
      for (const spec of importsOf(file)) {
        expect(spec, "deep import into atlas sources").not.toMatch(/atlas\/src|^atlas-kartographer\/(?!renderer$)/);
      }
    });
  }
});
