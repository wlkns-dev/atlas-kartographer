/**
 * @module ops/formats
 * Shapes of operations and batch documents. Drive validation of incoming
 * operations (CLI/MCP input) and the published `operations.schema.json`.
 * @since 0.1.0
 */

import { DEFS } from "../core/model/formats.js";
import {
  arr,
  bool,
  lit,
  nul,
  obj,
  ref,
  req,
  str,
  tagged,
  toJsonSchema,
  union,
  type JsonSchema,
  type ObjectShape,
  type PropertySpec,
  type Shape,
  type ShapeDefs,
} from "../core/model/shape.js";

const id = ref("id");

/** Derives a patch shape: no required keys; optional keys accept null (= remove). */
function patchOf(shape: Shape, exclude: readonly string[] = ["id"]): ObjectShape {
  const s = shape.kind === "ref" ? DEFS[shape.name]! : shape;
  if (s.kind !== "object") throw new Error("patchOf needs an object shape");
  const props: Record<string, PropertySpec> = {};
  for (const [k, p] of Object.entries(s.properties)) {
    if (exclude.includes(k)) continue;
    props[k] = { shape: p.required ? p.shape : union([p.shape, nul()]), required: false };
  }
  return {
    kind: "object",
    properties: props,
    description: "Patch: listed keys are replaced, null removes an optional key.",
  };
}

const mapInput = obj({
  id: req(id),
  name: req(str({ minLength: 1 })),
  description: str(),
  bounds: req(ref("rect")),
  parent: obj({ map: req(id), object: id }),
  regions: arr(ref("region")),
  layers: arr(ref("layer"), { minItems: 1 }),
  objects: arr(ref("mapObject")),
  areas: arr(ref("area")),
  metadata: ref("metadata"),
});

const objectType = obj({
  id: req(id),
  name: req(str()),
  description: str(),
  geometry: req(arr(ref("geometryType"), { minItems: 1, uniqueItems: true })),
  defaultLayer: id,
  style: ref("styleRef"),
  metadata: ref("metadata"),
});
const areaType = obj({
  id: req(id),
  name: req(str()),
  description: str(),
  style: ref("styleRef"),
  metadata: ref("metadata"),
});

const entityOps = (name: string, value: Shape, extraCreate: Record<string, Shape> = {}) => ({
  [`${name}.create`]: obj({ op: req(lit(`${name}.create`)), map: req(id), value: req(value), ...extraCreate }),
  [`${name}.update`]: obj({ op: req(lit(`${name}.update`)), map: req(id), id: req(id), set: req(patchOf(value)) }),
  [`${name}.remove`]: obj({ op: req(lit(`${name}.remove`)), map: req(id), id: req(id) }),
});

export const OPERATION_SHAPE = tagged("op", {
  "project.update": obj({
    op: req(lit("project.update")),
    set: req(
      obj({
        name: str({ minLength: 1 }),
        description: union([str(), nul()]),
        metadata: union([ref("metadata"), nul()]),
      }),
    ),
  }),
  "objectType.upsert": obj({ op: req(lit("objectType.upsert")), value: req(objectType) }),
  "objectType.remove": obj({ op: req(lit("objectType.remove")), id: req(id) }),
  "areaType.upsert": obj({ op: req(lit("areaType.upsert")), value: req(areaType) }),
  "areaType.remove": obj({ op: req(lit("areaType.remove")), id: req(id) }),
  "style.upsert": obj({ op: req(lit("style.upsert")), id: req(id), value: req(ref("style")) }),
  "style.remove": obj({ op: req(lit("style.remove")), id: req(id) }),
  "map.create": obj({ op: req(lit("map.create")), value: req(mapInput), file: ref("assetPath") }),
  "map.update": obj({
    op: req(lit("map.update")),
    map: req(id),
    set: req(
      obj({
        name: str({ minLength: 1 }),
        description: union([str(), nul()]),
        bounds: ref("rect"),
        parent: union([obj({ map: req(id), object: id }), nul()]),
        metadata: union([ref("metadata"), nul()]),
      }),
    ),
  }),
  "map.remove": obj({ op: req(lit("map.remove")), map: req(id) }),
  ...entityOps("region", ref("region"), { extendBounds: bool() }),
  ...entityOps("layer", ref("layer")),
  ...entityOps("object", ref("mapObject")),
  ...entityOps("area", ref("area")),
}) as Shape;

export const OPERATION_DEFS: ShapeDefs = { ...DEFS, operation: OPERATION_SHAPE };

/** A batch file (`atlas apply ops.json`) or MCP batch input. */
export const BATCH_SHAPE: Shape = obj({ $schema: str(), operations: req(arr(ref("operation"))) });

export const OPERATIONS_SCHEMA_FILE = {
  id: "atlas://schemas/operations.schema.json",
  file: "operations.schema.json",
  title: "Atlas operations batch",
} as const;

export function generateOperationsSchema(): JsonSchema {
  return toJsonSchema(BATCH_SHAPE, OPERATION_DEFS, {
    id: OPERATIONS_SCHEMA_FILE.id,
    title: OPERATIONS_SCHEMA_FILE.title,
  });
}
