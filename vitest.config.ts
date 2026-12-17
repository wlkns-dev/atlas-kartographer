/**
 * Root Vitest configuration for all workspace packages.
 * Workspace imports resolve to sources so tests never depend on a prior build.
 */
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const src = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      { find: /^atlas-kartographer\/renderer$/, replacement: src("./packages/atlas/src/renderer/index.ts") },
      { find: /^atlas-kartographer$/, replacement: src("./packages/atlas/src/index.ts") },
    ],
  },
  test: {
    include: ["packages/*/test/**/*.test.ts", "test/**/*.test.ts"],
    environment: "node",
    coverage: {
      provider: "v8",
      include: ["packages/*/src/**/*.ts"],
      // map-view.ts runs in Chromium (map-view.browser.test.ts), where v8 coverage of Node does not reach.
      // The editor UI runs in Chromium (editor.browser.test.ts) as well.
      exclude: [
        "**/index.ts",
        "packages/atlas/src/renderer/view/map-view.ts",
        "packages/editor/src/ui/**",
        "packages/editor/src/main.ts",
      ],
      reporter: ["text-summary", "json-summary", "html"],
      reportsDirectory: "coverage",
      // Critical areas (docs/testing/TESTSTRATEGIE.md). Thresholds are added per
      // directory as modules land, so other code cannot mask gaps here.
      thresholds: {
        "packages/atlas/src/core/geometry/**": { branches: 95, lines: 95, functions: 95, statements: 95 },
        "packages/atlas/src/core/coords/**": { branches: 95, lines: 95, functions: 95, statements: 95 },
        "packages/atlas/src/core/model/**": { branches: 90, lines: 90, functions: 90, statements: 90 },
        "packages/atlas/src/runtime/**": { branches: 90, lines: 90, functions: 90, statements: 90 },
        "packages/tools/src/project/**": { branches: 90, lines: 90, functions: 90, statements: 90 },
        "packages/tools/src/preview/**": { branches: 90, lines: 90, functions: 90, statements: 90 },
        "packages/tools/src/cli/**": { branches: 80, lines: 90, functions: 85, statements: 90 },
        "packages/editor/src/**": { branches: 90, lines: 90, functions: 90, statements: 90 },
        "packages/tools/src/mcp/**": { branches: 85, lines: 90, functions: 90, statements: 90 },
        "packages/atlas/src/ops/**": { branches: 90, lines: 90, functions: 90, statements: 90 },
        "packages/atlas/src/renderer/scene/**": { branches: 90, lines: 90, functions: 90, statements: 90 },
        "packages/atlas/src/renderer/view/**": { branches: 90, lines: 90, functions: 90, statements: 90 },
      },
    },
  },
});
