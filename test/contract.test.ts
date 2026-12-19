/**
 * @version 0.1.1
 * Contract tests between the core validator and the published JSON Schemas:
 * 1. schemas/*.schema.json are exactly what the core generates (no drift),
 * 2. Ajv (independent implementation) and the core agree on valid/invalid for
 *    all examples, all negative fixtures and hundreds of seeded mutations.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import {
  generateJsonSchemas,
  generateOperationsSchema,
  OPERATIONS_SCHEMA_FILE,
  printJson,
  validateDocument,
  validateOperationBatch,
  type DocumentKind,
} from "atlas-kartographer";

const root = fileURLToPath(new URL("..", import.meta.url));
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
const kindOf = (f: string): DocumentKind | null =>
  f.endsWith(".project.json")
    ? "project"
    : f.endsWith(".map.json")
      ? "map"
      : f.endsWith(".state.json")
        ? "runtimeState"
        : f.endsWith(".bundle.json")
          ? "bundle"
          : null;
const schemaIdOf: Record<DocumentKind, string> = {
  project: "atlas://schemas/project.schema.json",
  map: "atlas://schemas/map.schema.json",
  runtimeState: "atlas://schemas/runtime-state.schema.json",
  bundle: "atlas://schemas/bundle.schema.json",
};

const ajv = new Ajv2020({ allErrors: true, strict: true, allowUnionTypes: true });
const generated = { ...generateJsonSchemas(), [OPERATIONS_SCHEMA_FILE.file]: generateOperationsSchema() };
for (const schema of Object.values(generated)) ajv.addSchema(schema);
const ajvValid = (kind: DocumentKind, value: unknown) => ajv.getSchema(schemaIdOf[kind])!(value) as boolean;
const coreValid = (kind: DocumentKind, value: unknown) => validateDocument(kind, value).length === 0;

describe("published schemas", () => {
  it("are up to date with the core format definitions (run `npm run schemas`)", () => {
    for (const [file, schema] of Object.entries(generated)) {
      expect(readFileSync(join(root, "schemas", file), "utf8"), file).toBe(printJson(schema));
    }
  });

  it("are referenced correctly by the examples", () => {
    for (const file of walk(join(root, "examples")).filter((f) => kindOf(f))) {
      const ref = (JSON.parse(readFileSync(file, "utf8")) as { $schema?: string }).$schema;
      if (ref) expect(existsSync(join(dirname(file), ref)), relative(root, file)).toBe(true);
    }
  });
});

const documents = [
  ...walk(join(root, "examples")).map((f) => ({ f, expectValid: true })),
  ...walk(join(root, "schemas/fixtures/invalid")).map((f) => ({ f, expectValid: false })),
].filter(({ f }) => kindOf(f));

describe("core validator and Ajv agree", () => {
  it.each(documents.map((d) => [relative(root, d.f), d]))("%s", (_name, { f, expectValid }) => {
    const kind = kindOf(f)!;
    const value = JSON.parse(readFileSync(f, "utf8"));
    expect(ajvValid(kind, value)).toBe(expectValid);
    expect(coreValid(kind, value)).toBe(expectValid);
  });

  it("on seeded mutations of every example document", () => {
    let seed = 12345;
    const rnd = () => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return seed / 4294967296;
    };
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
    const replacements = [
      null,
      true,
      0,
      -1,
      1.5,
      "",
      "X Y",
      "../x",
      "a",
      [],
      [1],
      [1, 2],
      [1, 2, 3],
      {},
      { type: "Point" },
    ];

    type Node = { parent: Record<string, unknown> | unknown[]; key: string | number };
    const nodes = (v: unknown, out: Node[] = []): Node[] => {
      if (Array.isArray(v)) {
        v.forEach((x, i) => {
          out.push({ parent: v, key: i });
          nodes(x, out);
        });
      } else if (v && typeof v === "object") {
        for (const [k, x] of Object.entries(v)) {
          out.push({ parent: v as Record<string, unknown>, key: k });
          nodes(x, out);
        }
      }
      return out;
    };

    const examples = walk(join(root, "examples")).filter((f) => kindOf(f));
    let disagreements: string[] = [];
    let invalidSeen = 0;
    for (const file of examples) {
      const kind = kindOf(file)!;
      const original = readFileSync(file, "utf8");
      for (let i = 0; i < 150; i++) {
        const doc = JSON.parse(original) as unknown;
        const all = nodes(doc);
        const n = pick(all);
        const op = rnd();
        if (op < 0.5) {
          (n.parent as Record<string | number, unknown>)[n.key] = structuredClone(pick(replacements));
        } else if (op < 0.75) {
          if (Array.isArray(n.parent)) n.parent.splice(n.key as number, 1);
          else delete n.parent[n.key as string];
        } else if (!Array.isArray(n.parent)) {
          n.parent[pick(["positon", "colour", "extra", "Id"])] = 1;
        } else {
          n.parent.push(structuredClone(pick(replacements)));
        }
        const a = ajvValid(kind, doc);
        const c = coreValid(kind, doc);
        if (!a) invalidSeen++;
        if (a !== c) disagreements.push(`${relative(root, file)} #${i}: ajv=${a} core=${c} ${JSON.stringify(n.key)}`);
      }
    }
    disagreements = disagreements.slice(0, 10);
    expect(disagreements).toEqual([]);
    expect(invalidSeen).toBeGreaterThan(300); // the mutations actually exercise failures
  }, 60_000); // Includes the full geographic dataset; keep all 150 mutations per document.
});

describe("operation batches: core validator and Ajv agree", () => {
  const files = [
    ...walk(join(root, "examples")).map((f) => ({ f, expectValid: true })),
    ...walk(join(root, "schemas/fixtures/invalid")).map((f) => ({ f, expectValid: false })),
  ].filter(({ f }) => f.endsWith(".ops.json"));
  const ajvOps = ajv.getSchema(OPERATIONS_SCHEMA_FILE.id)!;

  it("has example and fixture batches", () => {
    expect(files.some((x) => x.expectValid)).toBe(true);
    expect(files.some((x) => !x.expectValid)).toBe(true);
  });

  it.each(files.map((d) => [relative(root, d.f), d]))("%s", (_name, { f, expectValid }) => {
    const value = JSON.parse(readFileSync(f, "utf8"));
    expect(ajvOps(value)).toBe(expectValid);
    expect(validateOperationBatch(value).length === 0).toBe(expectValid);
  });

  it("on hand-picked invalid operations", () => {
    const cases: unknown[] = [
      { operations: [{ op: "map.remove" }] },
      { operations: [{ op: "object.update", map: "m", id: "a", set: { bogus: 1 } }] },
      { operations: [{ op: "object.update", map: "m", id: "a", set: { id: "b" } }] },
      { operations: [{ op: "layer.create", map: "m", value: { id: "Bad Id", name: "x", order: 0 } }] },
      { operations: [{ op: "project.update", set: { maps: [] } }] },
      { operations: [{ op: "region.create", map: "m", value: { id: "r" }, extendBounds: "yes" }] },
      { operations: "nope" },
      { operations: [], extra: true },
    ];
    for (const value of cases) {
      expect(ajvOps(value), JSON.stringify(value)).toBe(false);
      expect(validateOperationBatch(value).length, JSON.stringify(value)).toBeGreaterThan(0);
    }
  });
});
