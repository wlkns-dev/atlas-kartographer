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
      exclude: ["**/index.ts"],
      reporter: ["text-summary", "json-summary", "html"],
      reportsDirectory: "coverage",
    },
  },
});
