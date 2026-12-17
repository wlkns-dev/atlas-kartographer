// @ts-check
/**
 * ESLint flat config. Enforces module boundaries (ADR-0003) and the
 * determinism / no-console rules (ADR-0010, ADR-0011) in addition to
 * typescript-eslint recommendations. test/architecture.test.ts double-checks.
 */
import js from "@eslint/js";
import tseslint from "typescript-eslint";

const atlasSrc = "packages/atlas/src";
const importBan = (patterns, message) => ({
  "no-restricted-imports": ["error", { patterns: [{ group: patterns, message }] }],
});

export default tseslint.config(
  { ignores: ["**/dist/**", "coverage/**", "node_modules/**", "**/*.d.ts", "**/.atlas/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: [
      "scripts/**/*.mjs",
      "*.js",
      "*.ts",
      "test/**/*.ts",
      "packages/*/test/**/*.ts",
      "packages/*/scripts/**/*.mjs",
      "packages/*/bin/**/*.js",
      "packages/tools/src/**/*.ts",
    ],
    languageOptions: {
      globals: {
        console: "readonly",
        process: "readonly",
        URL: "readonly",
        Buffer: "readonly",
        TextEncoder: "readonly",
        TextDecoder: "readonly",
      },
    },
  },
  {
    files: ["**/*.ts"],
    rules: {
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  {
    files: [`${atlasSrc}/**/*.ts`],
    rules: {
      "no-console": "error",
      "no-restricted-properties": [
        "error",
        { object: "Math", property: "random", message: "Inject a RandomSource (ADR-0010)." },
        { object: "Date", property: "now", message: "Time is supplied by the consumer (ADR-0010)." },
      ],
      "no-restricted-globals": [
        "error",
        { name: "setTimeout", message: "No timers in the library core (ADR-0010)." },
        { name: "setInterval", message: "No timers in the library core (ADR-0010)." },
        { name: "process", message: "No Node globals in the library (ADR-0003)." },
      ],
    },
  },
  {
    files: [`${atlasSrc}/core/**/*.ts`],
    rules: importBan(
      ["**/runtime/**", "**/ops/**", "**/renderer/**", "node:*"],
      "core must not depend on other layers (ADR-0003).",
    ),
  },
  {
    files: [`${atlasSrc}/runtime/**/*.ts`],
    rules: importBan(["**/ops/**", "**/renderer/**", "node:*"], "runtime may depend on core only (ADR-0003)."),
  },
  {
    files: [`${atlasSrc}/ops/**/*.ts`],
    rules: importBan(["**/renderer/**", "node:*"], "ops may depend on core and runtime only (ADR-0003)."),
  },
  {
    files: [`${atlasSrc}/renderer/**/*.ts`],
    rules: importBan(["**/ops/**", "node:*"], "renderer may depend on core and runtime only (ADR-0003)."),
  },
  {
    files: ["packages/tools/src/**/*.ts", "packages/editor/src/**/*.ts"],
    rules: importBan(
      ["**/atlas/src/**", "atlas-kartographer/*/**"],
      "Use the public atlas-kartographer entry points only (ADR-0003).",
    ),
  },
);
