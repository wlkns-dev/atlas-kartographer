/**
 * @module scripts/check-schemas
 * Validates all example data against the published JSON Schemas and
 * ensures every fixture in schemas/fixtures/invalid is rejected.
 * @since 0.1.0
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";

const root = new URL("..", import.meta.url).pathname;
const read = (p) => JSON.parse(readFileSync(p, "utf8"));
const walk = (dir) =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

const ajv = new Ajv2020({ allErrors: true, strict: true, allowUnionTypes: true });
for (const f of ["project", "map", "runtime-state", "bundle", "operations"]) {
  ajv.addSchema(read(join(root, "schemas", `${f}.schema.json`)));
}
const validators = {
  project: ajv.getSchema("atlas://schemas/project.schema.json"),
  map: ajv.getSchema("atlas://schemas/map.schema.json"),
  state: ajv.getSchema("atlas://schemas/runtime-state.schema.json"),
  bundle: ajv.getSchema("atlas://schemas/bundle.schema.json"),
  operations: ajv.getSchema("atlas://schemas/operations.schema.json"),
};
const kindOf = (file) =>
  file.endsWith("atlas.project.json") || file.endsWith(".project.json")
    ? "project"
    : file.endsWith(".map.json")
      ? "map"
      : file.endsWith(".state.json")
        ? "state"
        : file.endsWith(".bundle.json")
          ? "bundle"
          : file.endsWith(".ops.json")
            ? "operations"
            : null;

let failures = 0;
const report = (ok, file, msg = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${relative(root, file)}${msg ? ` – ${msg}` : ""}`);
};

for (const file of walk(join(root, "examples")).filter((f) => f.endsWith(".json"))) {
  const kind = kindOf(file);
  if (!kind) continue;
  const valid = validators[kind](read(file));
  report(valid, file, valid ? "" : ajv.errorsText(validators[kind].errors));
}
for (const file of walk(join(root, "schemas", "fixtures", "invalid"))) {
  const kind = kindOf(file);
  const valid = validators[kind](read(file));
  report(!valid, file, valid ? "expected to be rejected" : "rejected as expected");
}

if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nall schema checks passed");
