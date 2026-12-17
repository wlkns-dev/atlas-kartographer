/**
 * @module core/model/shape
 * Minimal declarative schema language used as the single source of truth for
 * Atlas data formats. One shape definition drives
 *   1. structural validation in the core (no Ajv, no dependencies) and
 *   2. generation of the published JSON Schemas (draft 2020-12).
 * Only the JSON Schema features Atlas needs are supported (ADR-0009).
 * @since 0.1.0
 */

interface Base {
  readonly description?: string;
}
export interface StringShape extends Base {
  readonly kind: "string";
  readonly pattern?: string;
  readonly minLength?: number;
  readonly maxLength?: number;
}
export interface NumberShape extends Base {
  readonly kind: "number";
  readonly integer?: boolean;
  readonly minimum?: number;
  readonly exclusiveMinimum?: number;
  readonly maximum?: number;
}
export interface BooleanShape extends Base {
  readonly kind: "boolean";
}
export interface NullShape extends Base {
  readonly kind: "null";
}
export interface ConstShape extends Base {
  readonly kind: "const";
  readonly value: string | number | boolean;
}
export interface EnumShape extends Base {
  readonly kind: "enum";
  readonly values: readonly (string | number)[];
}
export interface ArrayShape extends Base {
  readonly kind: "array";
  readonly items: Shape;
  readonly minItems?: number;
  readonly maxItems?: number;
  readonly uniqueItems?: boolean;
}
export interface TupleShape extends Base {
  readonly kind: "tuple";
  readonly items: readonly Shape[];
}
export interface PropertySpec {
  readonly shape: Shape;
  readonly required: boolean;
}
export interface ObjectShape extends Base {
  readonly kind: "object";
  /** Property order defines the canonical key order on serialization. */
  readonly properties: Readonly<Record<string, PropertySpec>>;
}
export interface RecordShape extends Base {
  readonly kind: "record";
  readonly keyPattern: string;
  readonly values: Shape;
}
export interface UnionShape extends Base {
  readonly kind: "union";
  readonly options: readonly Shape[];
}
export interface TaggedShape extends Base {
  readonly kind: "tagged";
  readonly tag: string;
  readonly variants: Readonly<Record<string, ObjectShape>>;
}
export interface RefShape extends Base {
  readonly kind: "ref";
  readonly name: string;
}
/** Free JSON object (metadata). Never interpreted by Atlas. */
export interface JsonObjectShape extends Base {
  readonly kind: "jsonObject";
}

export type Shape =
  | StringShape
  | NumberShape
  | BooleanShape
  | NullShape
  | ConstShape
  | EnumShape
  | ArrayShape
  | TupleShape
  | ObjectShape
  | RecordShape
  | UnionShape
  | TaggedShape
  | RefShape
  | JsonObjectShape;

export type ShapeDefs = Readonly<Record<string, Shape>>;

// ---------------------------------------------------------------------------
// Constructors (keep definitions compact and readable)

type Opt<T> = Omit<T, "kind">;
export const str = (o: Opt<StringShape> = {}): StringShape => ({ kind: "string", ...o });
export const num = (o: Opt<NumberShape> = {}): NumberShape => ({ kind: "number", ...o });
export const int = (o: Opt<NumberShape> = {}): NumberShape => ({ kind: "number", integer: true, ...o });
export const bool = (o: Opt<BooleanShape> = {}): BooleanShape => ({ kind: "boolean", ...o });
export const nul = (): NullShape => ({ kind: "null" });
export const lit = (value: ConstShape["value"], o: Opt<Omit<ConstShape, "value">> = {}): ConstShape => ({
  kind: "const",
  value,
  ...o,
});
export const oneOfValues = (values: readonly (string | number)[], o: Base = {}): EnumShape => ({
  kind: "enum",
  values,
  ...o,
});
export const arr = (items: Shape, o: Opt<Omit<ArrayShape, "items">> = {}): ArrayShape => ({
  kind: "array",
  items,
  ...o,
});
export const tuple = (items: readonly Shape[], o: Base = {}): TupleShape => ({ kind: "tuple", items, ...o });
export const record = (keyPattern: string, values: Shape, o: Base = {}): RecordShape => ({
  kind: "record",
  keyPattern,
  values,
  ...o,
});
export const union = (options: readonly Shape[], o: Base = {}): UnionShape => ({ kind: "union", options, ...o });
export const ref = (name: string, o: Base = {}): RefShape => ({ kind: "ref", name, ...o });
export const jsonObject = (o: Base = {}): JsonObjectShape => ({ kind: "jsonObject", ...o });
export const tagged = (tag: string, variants: Record<string, ObjectShape>, o: Base = {}): TaggedShape => ({
  kind: "tagged",
  tag,
  variants,
  ...o,
});

/** `req(shape)` marks a required property; plain shapes are optional. */
export const req = (shape: Shape): PropertySpec => ({ shape, required: true });
export function obj(properties: Record<string, Shape | PropertySpec>, o: Base = {}): ObjectShape {
  const props: Record<string, PropertySpec> = {};
  for (const [k, v] of Object.entries(properties)) props[k] = "shape" in v ? v : { shape: v, required: false };
  return { kind: "object", properties: props, ...o };
}

// ---------------------------------------------------------------------------
// Validation

export interface ShapeIssue {
  /** JSON Pointer to the offending value. */
  readonly path: string;
  readonly message: string;
  readonly hint?: string;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const regexCache = new Map<string, RegExp>();
const regex = (pattern: string): RegExp => {
  let r = regexCache.get(pattern);
  if (!r) {
    // JSON Schema patterns are ECMA-262 regexes; Ajv also compiles with the "u" flag.
    r = new RegExp(pattern, "u");
    regexCache.set(pattern, r);
  }
  return r;
};

/** Escapes a property name for use inside a JSON Pointer (RFC 6901). */
export const pointerSegment = (s: string | number): string => String(s).replace(/~/g, "~0").replace(/\//g, "~1");

const describeType = (v: unknown): string => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);

/** Validates `value` against `shape`; returns all issues (empty = valid). */
export function validateShape(shape: Shape, value: unknown, defs: ShapeDefs, path = ""): ShapeIssue[] {
  const issues: ShapeIssue[] = [];
  check(shape, value, path, defs, issues);
  return issues;
}

function check(shape: Shape, value: unknown, path: string, defs: ShapeDefs, out: ShapeIssue[]): void {
  switch (shape.kind) {
    case "string": {
      if (typeof value !== "string")
        return void out.push({ path, message: `Expected string, got ${describeType(value)}` });
      const len = [...value].length;
      if (shape.minLength !== undefined && len < shape.minLength) {
        out.push({ path, message: `String must have at least ${shape.minLength} character(s)` });
      }
      if (shape.maxLength !== undefined && len > shape.maxLength) {
        out.push({ path, message: `String must have at most ${shape.maxLength} character(s)` });
      }
      if (shape.pattern !== undefined && !regex(shape.pattern).test(value)) {
        out.push({
          path,
          message: `String '${value}' does not match the required format`,
          hint: shape.description ?? shape.pattern,
        });
      }
      return;
    }
    case "number": {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        return void out.push({ path, message: `Expected finite number, got ${describeType(value)}` });
      }
      if (shape.integer && !Number.isInteger(value)) out.push({ path, message: `Expected integer, got ${value}` });
      if (shape.minimum !== undefined && value < shape.minimum)
        out.push({ path, message: `Must be >= ${shape.minimum}` });
      if (shape.exclusiveMinimum !== undefined && value <= shape.exclusiveMinimum) {
        out.push({ path, message: `Must be > ${shape.exclusiveMinimum}` });
      }
      if (shape.maximum !== undefined && value > shape.maximum)
        out.push({ path, message: `Must be <= ${shape.maximum}` });
      return;
    }
    case "boolean":
      if (typeof value !== "boolean") out.push({ path, message: `Expected boolean, got ${describeType(value)}` });
      return;
    case "null":
      if (value !== null) out.push({ path, message: `Expected null, got ${describeType(value)}` });
      return;
    case "const":
      if (value !== shape.value) out.push({ path, message: `Expected ${JSON.stringify(shape.value)}` });
      return;
    case "enum":
      if (!shape.values.includes(value as string | number)) {
        out.push({ path, message: `Expected one of: ${shape.values.join(", ")}`, ...suggest(value, shape.values) });
      }
      return;
    case "array": {
      if (!Array.isArray(value)) return void out.push({ path, message: `Expected array, got ${describeType(value)}` });
      if (shape.minItems !== undefined && value.length < shape.minItems) {
        out.push({ path, message: `Array must have at least ${shape.minItems} item(s)` });
      }
      if (shape.maxItems !== undefined && value.length > shape.maxItems) {
        out.push({ path, message: `Array must have at most ${shape.maxItems} item(s)` });
      }
      if (shape.uniqueItems) {
        const seen = new Set<string>();
        value.forEach((v, i) => {
          const key = JSON.stringify(v);
          if (seen.has(key)) out.push({ path: `${path}/${i}`, message: "Duplicate array item" });
          seen.add(key);
        });
      }
      value.forEach((v, i) => check(shape.items, v, `${path}/${i}`, defs, out));
      return;
    }
    case "tuple": {
      if (!Array.isArray(value)) return void out.push({ path, message: `Expected array, got ${describeType(value)}` });
      if (value.length !== shape.items.length) {
        return void out.push({ path, message: `Expected exactly ${shape.items.length} item(s), got ${value.length}` });
      }
      shape.items.forEach((s, i) => check(s, value[i], `${path}/${i}`, defs, out));
      return;
    }
    case "object": {
      if (!isPlainObject(value)) return void out.push({ path, message: `Expected object, got ${describeType(value)}` });
      const known = Object.keys(shape.properties);
      for (const [name, spec] of Object.entries(shape.properties)) {
        if (Object.hasOwn(value, name)) check(spec.shape, value[name], `${path}/${pointerSegment(name)}`, defs, out);
        else if (spec.required) out.push({ path, message: `Missing required property '${name}'` });
      }
      for (const name of Object.keys(value)) {
        if (!Object.hasOwn(shape.properties, name)) {
          out.push({
            path: `${path}/${pointerSegment(name)}`,
            message: `Unknown property '${name}'`,
            ...suggest(name, known),
          });
        }
      }
      return;
    }
    case "record": {
      if (!isPlainObject(value)) return void out.push({ path, message: `Expected object, got ${describeType(value)}` });
      for (const [k, v] of Object.entries(value)) {
        const p = `${path}/${pointerSegment(k)}`;
        if (!regex(shape.keyPattern).test(k))
          out.push({ path: p, message: `Key '${k}' does not match the required format` });
        check(shape.values, v, p, defs, out);
      }
      return;
    }
    case "union": {
      let best: ShapeIssue[] | undefined;
      for (const option of shape.options) {
        const sub: ShapeIssue[] = [];
        check(option, value, path, defs, sub);
        if (sub.length === 0) return;
        if (!best || sub.length < best.length) best = sub;
      }
      out.push(...(best ?? [{ path, message: "No allowed form" }]));
      return;
    }
    case "tagged": {
      if (!isPlainObject(value)) return void out.push({ path, message: `Expected object, got ${describeType(value)}` });
      const tag = value[shape.tag];
      const names = Object.keys(shape.variants);
      const variant = typeof tag === "string" && Object.hasOwn(shape.variants, tag) ? shape.variants[tag] : undefined;
      if (!variant) {
        return void out.push({
          path: `${path}/${pointerSegment(shape.tag)}`,
          message:
            tag === undefined
              ? `Missing '${shape.tag}' (one of: ${names.join(", ")})`
              : `Unknown ${shape.tag} '${String(tag)}' (one of: ${names.join(", ")})`,
          ...suggest(tag, names),
        });
      }
      check(variant, value, path, defs, out);
      return;
    }
    case "ref": {
      const target = defs[shape.name];
      if (!target) throw new Error(`Shape definition '${shape.name}' is missing`);
      check(target, value, path, defs, out);
      return;
    }
    case "jsonObject":
      if (!isPlainObject(value)) out.push({ path, message: `Expected object, got ${describeType(value)}` });
      return;
  }
}

/** Suggests the closest known name for typos (helps agents correct themselves). */
function suggest(value: unknown, candidates: readonly (string | number)[]): { hint?: string } {
  if (typeof value !== "string") return {};
  let best: string | undefined;
  let bestDistance = Infinity;
  for (const c of candidates) {
    const d = editDistance(value.toLowerCase(), String(c).toLowerCase());
    if (d < bestDistance) {
      bestDistance = d;
      best = String(c);
    }
  }
  return best !== undefined && bestDistance <= Math.max(2, Math.floor(value.length / 3))
    ? { hint: `Did you mean '${best}'?` }
    : {};
}

export function editDistance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]!;
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]!;
      prev[j] = Math.min(prev[j]! + 1, prev[j - 1]! + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length]!;
}

// ---------------------------------------------------------------------------
// JSON Schema generation

export type JsonSchema = { [key: string]: unknown };

/** Emits a self-contained JSON Schema (draft 2020-12) including all reachable $defs. */
export function toJsonSchema(root: Shape, defs: ShapeDefs, meta: { id: string; title: string }): JsonSchema {
  const used = new Set<string>();
  const body = emit(root, defs, used);
  const emittedDefs: JsonSchema = {};
  // Emit transitively referenced definitions (sorted for stable output).
  const done = new Set<string>();
  for (;;) {
    const pending = [...used].filter((n) => !done.has(n)).sort();
    if (pending.length === 0) break;
    for (const name of pending) {
      done.add(name);
      emittedDefs[name] = emit(defs[name]!, defs, used);
    }
  }
  const sortedDefs: JsonSchema = {};
  for (const k of Object.keys(emittedDefs).sort()) sortedDefs[k] = emittedDefs[k];
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: meta.id,
    title: meta.title,
    ...body,
    ...(done.size ? { $defs: sortedDefs } : {}),
  };
}

function emit(shape: Shape, defs: ShapeDefs, used: Set<string>): JsonSchema {
  const d = shape.description !== undefined ? { description: shape.description } : {};
  const opt = <K extends string, V>(k: K, v: V | undefined) => (v === undefined ? {} : { [k]: v });
  switch (shape.kind) {
    case "string":
      return {
        type: "string",
        ...d,
        ...opt("minLength", shape.minLength),
        ...opt("maxLength", shape.maxLength),
        ...opt("pattern", shape.pattern),
      };
    case "number":
      return {
        type: shape.integer ? "integer" : "number",
        ...d,
        ...opt("minimum", shape.minimum),
        ...opt("exclusiveMinimum", shape.exclusiveMinimum),
        ...opt("maximum", shape.maximum),
      };
    case "boolean":
      return { type: "boolean", ...d };
    case "null":
      return { type: "null", ...d };
    case "const":
      return { const: shape.value, ...d };
    case "enum":
      return { enum: [...shape.values], ...d };
    case "array":
      return {
        type: "array",
        ...d,
        items: emit(shape.items, defs, used),
        ...opt("minItems", shape.minItems),
        ...opt("maxItems", shape.maxItems),
        ...(shape.uniqueItems ? { uniqueItems: true } : {}),
      };
    case "tuple":
      return {
        type: "array",
        ...d,
        prefixItems: shape.items.map((s) => emit(s, defs, used)),
        minItems: shape.items.length,
        maxItems: shape.items.length,
      };
    case "object": {
      const required = Object.entries(shape.properties)
        .filter(([, p]) => p.required)
        .map(([k]) => k);
      const properties: JsonSchema = {};
      for (const [k, p] of Object.entries(shape.properties)) properties[k] = emit(p.shape, defs, used);
      return {
        type: "object",
        ...d,
        ...(required.length ? { required } : {}),
        additionalProperties: false,
        properties,
      };
    }
    case "record":
      return {
        type: "object",
        ...d,
        propertyNames: { pattern: shape.keyPattern },
        additionalProperties: emit(shape.values, defs, used),
      };
    case "union":
      return { ...d, anyOf: shape.options.map((s) => emit(s, defs, used)) };
    case "tagged":
      return { ...d, oneOf: Object.values(shape.variants).map((s) => emit(s, defs, used)) };
    case "ref":
      used.add(shape.name);
      return { $ref: `#/$defs/${shape.name}`, ...d };
    case "jsonObject":
      return { type: "object", ...d };
  }
}
