/**
 * @module core/model/schemas
 * Generates the published JSON Schemas from the format shapes.
 * @since 0.1.0
 */

import { DEFS, DOCUMENT_SHAPES, SCHEMA_FILES, type DocumentKind } from "./formats.js";
import { toJsonSchema, type JsonSchema } from "./shape.js";

export function generateJsonSchema(kind: DocumentKind): JsonSchema {
  const meta = SCHEMA_FILES[kind];
  return toJsonSchema(DOCUMENT_SHAPES[kind], DEFS, { id: meta.id, title: meta.title });
}

/** All published schema files: file name → schema. */
export function generateJsonSchemas(): Record<string, JsonSchema> {
  const out: Record<string, JsonSchema> = {};
  for (const kind of Object.keys(SCHEMA_FILES) as DocumentKind[])
    out[SCHEMA_FILES[kind].file] = generateJsonSchema(kind);
  return out;
}
