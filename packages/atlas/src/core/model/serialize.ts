/**
 * @module core/model/serialize
 * Canonical, Git-friendly JSON for Atlas documents (ADR-0009):
 * - key order as defined in the format (unknown keys last, sorted),
 * - lists of entities sorted by `id` (lists with `order` by order, then id),
 * - free metadata objects with sorted keys,
 * - 2-space indentation, LF, trailing newline,
 * - number arrays (coordinates, matrices) on one line,
 * - shortest round-trip number formatting, `-0` written as `0`.
 * Serializing twice yields identical bytes. Values are not rounded (no data loss).
 * @since 0.1.0
 */

import { DEFS, DOCUMENT_SHAPES, type DocumentKind } from "./formats.js";
import { validateShape, type Shape, type ShapeDefs } from "./shape.js";

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Returns a canonical deep copy of `value` according to the document format. */
export function canonicalize(kind: DocumentKind, value: unknown): unknown {
  return canon(DOCUMENT_SHAPES[kind], value, DEFS);
}

function canon(shape: Shape, value: unknown, defs: ShapeDefs): unknown {
  switch (shape.kind) {
    case "ref":
      return canon(defs[shape.name]!, value, defs);
    case "number":
      return Object.is(value, -0) ? 0 : value;
    case "tuple":
      return Array.isArray(value)
        ? value.map((v, i) => canon(shape.items[i] ?? { kind: "jsonObject" }, v, defs))
        : value;
    case "array": {
      if (!Array.isArray(value)) return value;
      const items = value.map((v) => canon(shape.items, v, defs));
      const item = resolve(shape.items, defs);
      if (item.kind === "object" && "id" in item.properties) {
        const hasOrder = "order" in item.properties;
        return [...items].sort((a, b) => compareEntities(a, b, hasOrder));
      }
      return items;
    }
    case "object": {
      if (!isPlainObject(value)) return value;
      const out: Record<string, unknown> = {};
      for (const [k, spec] of Object.entries(shape.properties)) {
        if (Object.hasOwn(value, k) && value[k] !== undefined) out[k] = canon(spec.shape, value[k], defs);
      }
      for (const k of Object.keys(value).sort()) {
        if (!Object.hasOwn(shape.properties, k) && value[k] !== undefined) out[k] = sortKeysDeep(value[k]);
      }
      return out;
    }
    case "record": {
      if (!isPlainObject(value)) return value;
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(value).sort()) out[k] = canon(shape.values, value[k], defs);
      return out;
    }
    case "tagged": {
      if (!isPlainObject(value)) return value;
      const tag = value[shape.tag];
      const variant = typeof tag === "string" ? shape.variants[tag] : undefined;
      return variant ? canon(variant, value, defs) : sortKeysDeep(value);
    }
    case "union": {
      const match = shape.options.find((o) => validateShape(o, value, defs).length === 0);
      return match ? canon(match, value, defs) : sortKeysDeep(value);
    }
    case "jsonObject":
      return sortKeysDeep(value);
    default:
      return value;
  }
}

function resolve(shape: Shape, defs: ShapeDefs): Shape {
  let s = shape;
  while (s.kind === "ref") s = defs[s.name]!;
  return s;
}

function compareEntities(a: unknown, b: unknown, byOrder: boolean): number {
  const ra = a as { id?: unknown; order?: unknown };
  const rb = b as { id?: unknown; order?: unknown };
  if (byOrder && typeof ra.order === "number" && typeof rb.order === "number" && ra.order !== rb.order) {
    return ra.order - rb.order;
  }
  const ia = String(ra.id);
  const ib = String(rb.id);
  return ia < ib ? -1 : ia > ib ? 1 : 0;
}

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (!isPlainObject(value)) return Object.is(value, -0) ? 0 : value;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(value).sort()) if (value[k] !== undefined) out[k] = sortKeysDeep(value[k]);
  return out;
}

/**
 * JSON printer used for all Atlas files: like JSON.stringify(v, null, 2) but
 * arrays that contain only numbers are printed on one line.
 */
export function printJson(value: unknown): string {
  return `${print(value, "")}\n`;
}

function print(value: unknown, indent: string): string {
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    if (value.every((v) => typeof v === "number")) return `[${value.map((v) => printScalar(v)).join(", ")}]`;
    const inner = indent + "  ";
    return `[\n${value.map((v) => inner + print(v, inner)).join(",\n")}\n${indent}]`;
  }
  if (isPlainObject(value)) {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined);
    if (keys.length === 0) return "{}";
    const inner = indent + "  ";
    return `{\n${keys.map((k) => `${inner}${JSON.stringify(k)}: ${print(value[k], inner)}`).join(",\n")}\n${indent}}`;
  }
  return printScalar(value);
}

function printScalar(value: unknown): string {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError(`Cannot serialize non-finite number ${value}`);
    return Object.is(value, -0) ? "0" : String(value);
  }
  return JSON.stringify(value);
}

/** Canonical file content for a document. */
export const serializeDocument = (kind: DocumentKind, value: unknown): string => printJson(canonicalize(kind, value));
