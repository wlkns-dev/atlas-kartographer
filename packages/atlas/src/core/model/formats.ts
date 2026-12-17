/**
 * @module core/model/formats
 * Shape definitions of all Atlas data formats (schema version 1). Single
 * source of truth for the core validator and the published JSON Schemas in
 * `schemas/` (generated, see `npm run schemas`). Keep `types.ts` in sync.
 * @since 0.1.0
 */

import {
  arr,
  bool,
  int,
  jsonObject,
  lit,
  num,
  obj,
  oneOfValues,
  record,
  ref,
  req,
  str,
  tagged,
  tuple,
  union,
  nul,
  type Shape,
  type ShapeDefs,
} from "./shape.js";

export const ID_PATTERN = "^[a-z0-9][a-z0-9_-]{0,127}$";
export const STATE_PATTERN = "^[a-z][a-z0-9_-]{0,63}$";
/** Relative project path with '/', no absolute paths, drive letters, '..' segments or backslashes. */
export const ASSET_PATH_PATTERN = "^(?!/)(?![A-Za-z]:)(?!.*(^|/)\\.\\.(/|$))(?!.*\\\\)[^\\u0000]+$";

const id = ref("id");
const metadata = ref("metadata");
const styleRef = ref("styleRef");

const point = obj({ type: req(lit("Point")), coordinates: req(ref("vec2")) });
const lineString = obj({ type: req(lit("LineString")), coordinates: req(arr(ref("vec2"), { minItems: 2 })) });
const polygon = obj({
  type: req(lit("Polygon")),
  coordinates: req(
    arr(ref("linearRing"), {
      minItems: 1,
      description: "First ring is the outer boundary, further rings are holes.",
    }),
  ),
});

const styleParts = {
  marker: obj({
    shape: oneOfValues(["circle", "square", "diamond", "pin", "icon"]),
    size: num({ exclusiveMinimum: 0 }),
    fill: ref("color"),
    stroke: ref("color"),
    strokeWidth: num({ minimum: 0 }),
    icon: ref("assetPath"),
    opacity: ref("opacity"),
  }),
  line: obj({
    stroke: ref("color"),
    width: num({ minimum: 0 }),
    dash: arr(num({ minimum: 0 })),
    opacity: ref("opacity"),
    cap: oneOfValues(["butt", "round", "square"]),
    join: oneOfValues(["miter", "round", "bevel"]),
  }),
  fill: obj({ color: ref("color"), opacity: ref("opacity") }),
  label: obj({
    show: oneOfValues(["always", "hover", "never"]),
    font: str(),
    size: num({ exclusiveMinimum: 0 }),
    weight: union([num(), str()]),
    color: ref("color"),
    halo: ref("color"),
    offset: ref("vec2"),
  }),
};

const placementRect = obj({ type: req(lit("rect")), bounds: req(ref("rect")) });
const placementAffine = obj({
  type: req(lit("affine")),
  matrix: req(
    arr(num(), {
      minItems: 6,
      maxItems: 6,
      description: "[a, b, c, d, e, f]: x = a*u + c*v + e, y = b*u + d*v + f",
    }),
  ),
});
const placementControlPoints = obj({
  type: req(lit("controlPoints")),
  points: req(arr(obj({ image: req(ref("vec2")), world: req(ref("vec2")) }), { minItems: 3 })),
});

export const DEFS: ShapeDefs = {
  id: str({ pattern: ID_PATTERN, description: "Stable identifier: lowercase letters, digits, '_' and '-'." }),
  stateName: str({ pattern: STATE_PATTERN }),
  schemaVersion: lit(1),
  metadata: jsonObject({ description: "Free consumer-defined data. Never interpreted by Atlas." }),
  vec2: tuple([num(), num()]),
  rect: obj({
    x: req(num()),
    y: req(num()),
    width: req(num({ exclusiveMinimum: 0 })),
    height: req(num({ exclusiveMinimum: 0 })),
  }),
  assetPath: str({
    pattern: ASSET_PATH_PATTERN,
    description: "Relative path inside the project directory using '/'. No absolute paths, no '..'.",
  }),
  color: str({ minLength: 1, maxLength: 64 }),
  opacity: num({ minimum: 0, maximum: 1 }),
  linearRing: arr(ref("vec2"), {
    minItems: 4,
    description: "Closed ring: first and last position are equal (checked by the validator).",
  }),
  geometry: tagged("type", { Point: point, LineString: lineString, Polygon: polygon }),
  polygon,
  geometryType: oneOfValues(["Point", "LineString", "Polygon"]),
  styleProps: obj(styleParts),
  style: obj({ ...styleParts, states: record(STATE_PATTERN, ref("styleProps")) }),
  styleRef: union([id, ref("style")]),
  link: obj({ rel: req(ref("stateName")), map: id, object: id, area: id }),
  lifecycle: obj({ createdAt: num(), expiresAt: num() }),
  mapObject: obj({
    id: req(id),
    type: req(id),
    name: req(str()),
    geometry: req(ref("geometry")),
    layer: id,
    region: id,
    label: union([str(), nul()]),
    style: styleRef,
    visible: bool(),
    interactive: bool(),
    state: union([ref("stateName"), nul()]),
    lifecycle: ref("lifecycle"),
    links: arr(ref("link")),
    metadata,
  }),
  placement: tagged(
    "type",
    { rect: placementRect, affine: placementAffine, controlPoints: placementControlPoints },
    { description: "Maps normalized image coordinates (u, v in [0, 1]) to world coordinates." },
  ),
  region: obj({
    id: req(id),
    name: req(str()),
    bounds: req(ref("rect")),
    background: obj({
      asset: req(ref("assetPath")),
      width: req(int({ minimum: 1, description: "Image width in pixels." })),
      height: req(int({ minimum: 1, description: "Image height in pixels." })),
      opacity: ref("opacity"),
      placement: req(ref("placement")),
    }),
    metadata,
  }),
  layer: obj({ id: req(id), name: req(str()), order: req(int()), visible: bool(), metadata }),
  area: obj({
    id: req(id),
    type: req(id),
    name: req(str()),
    geometry: req(ref("polygon")),
    visible: bool(),
    style: styleRef,
    metadata,
  }),
  objectOverride: obj({
    visible: bool(),
    interactive: bool(),
    state: union([ref("stateName"), nul()]),
    style: styleRef,
  }),
};

export const PROJECT_SHAPE: Shape = obj({
  $schema: str(),
  schemaVersion: req(ref("schemaVersion")),
  id: req(id),
  name: req(str({ minLength: 1 })),
  description: str(),
  maps: req(arr(obj({ id: req(id), file: req(ref("assetPath")) }))),
  objectTypes: arr(
    obj({
      id: req(id),
      name: req(str()),
      description: str(),
      geometry: req(arr(ref("geometryType"), { minItems: 1, uniqueItems: true })),
      defaultLayer: id,
      style: styleRef,
      metadata,
    }),
  ),
  areaTypes: arr(obj({ id: req(id), name: req(str()), description: str(), style: styleRef, metadata })),
  styles: record(ID_PATTERN, ref("style")),
  metadata,
});

export const MAP_SHAPE: Shape = obj({
  $schema: str(),
  schemaVersion: req(ref("schemaVersion")),
  id: req(id),
  name: req(str({ minLength: 1 })),
  description: str(),
  bounds: req(ref("rect", { description: "Informative world bounds: initial view, fit, default placement area." })),
  parent: obj({ map: req(id), object: id }),
  regions: req(arr(ref("region"))),
  layers: req(arr(ref("layer"), { minItems: 1 })),
  objects: req(arr(ref("mapObject"))),
  areas: req(arr(ref("area"))),
  metadata,
});

export const RUNTIME_STATE_SHAPE: Shape = obj({
  schemaVersion: req(ref("schemaVersion")),
  kind: req(lit("atlas-runtime-state")),
  maps: req(
    record(
      ID_PATTERN,
      obj({
        objects: arr(ref("mapObject"), { description: "Dynamic objects (origin = dynamic)." }),
        overrides: record(ID_PATTERN, ref("objectOverride"), {
          description: "Presentation overrides for static objects. Geometry and type cannot be overridden.",
        }),
        layers: record(ID_PATTERN, obj({ visible: bool() })),
      }),
    ),
  ),
});

/** Media types that may be embedded in bundles, by file extension. */
export const ASSET_MEDIA_TYPES: Readonly<Record<string, string>> = {
  svg: "image/svg+xml",
  png: "image/png",
  webp: "image/webp",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
};

export const DATA_URI_PATTERN = "^data:image/(svg\\+xml|png|webp|jpeg|gif);base64,[A-Za-z0-9+/]*={0,2}$";

/** Single-file export: project, all maps and optionally embedded assets (ADR-0009). */
export const BUNDLE_SHAPE: Shape = obj(
  {
    $schema: str(),
    schemaVersion: req(ref("schemaVersion")),
    format: req(lit("atlas-bundle")),
    project: req(PROJECT_SHAPE),
    maps: req(arr(MAP_SHAPE)),
    assets: record(ASSET_PATH_PATTERN, str({ pattern: DATA_URI_PATTERN }), {
      description: "Embedded assets: project-relative path → base64 data URI.",
    }),
  },
  { description: "Atlas bundle: project, maps and embedded assets in one file." },
);

export type DocumentKind = "project" | "map" | "runtimeState" | "bundle";

export const DOCUMENT_SHAPES: Readonly<Record<DocumentKind, Shape>> = {
  project: PROJECT_SHAPE,
  map: MAP_SHAPE,
  runtimeState: RUNTIME_STATE_SHAPE,
  bundle: BUNDLE_SHAPE,
};

/** Published schema files (id, file name, title). */
export const SCHEMA_FILES: Readonly<Record<DocumentKind, { id: string; file: string; title: string }>> = {
  project: {
    id: "atlas://schemas/project.schema.json",
    file: "project.schema.json",
    title: "Atlas project definition (atlas.project.json)",
  },
  map: {
    id: "atlas://schemas/map.schema.json",
    file: "map.schema.json",
    title: "Atlas map definition (maps/<id>.map.json)",
  },
  runtimeState: {
    id: "atlas://schemas/runtime-state.schema.json",
    file: "runtime-state.schema.json",
    title: "Atlas runtime state (dynamic overlay snapshot)",
  },
  bundle: {
    id: "atlas://schemas/bundle.schema.json",
    file: "bundle.schema.json",
    title: "Atlas bundle (*.bundle.json: project, maps and embedded assets)",
  },
};
