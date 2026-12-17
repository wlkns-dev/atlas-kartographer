/**
 * @module core/model
 * Data model, validation, serialization and migration of Atlas documents.
 * @since 0.1.0
 */

export * from "./types.js";
export * from "./diagnostics.js";
export {
  DOCUMENT_SHAPES,
  SCHEMA_FILES,
  ID_PATTERN,
  STATE_PATTERN,
  ASSET_PATH_PATTERN,
  ASSET_MEDIA_TYPES,
  DATA_URI_PATTERN,
  type DocumentKind,
} from "./formats.js";
export { validateShape, editDistance, type Shape, type ShapeIssue, type JsonSchema } from "./shape.js";
export * from "./validate.js";
export * from "./serialize.js";
export * from "./migrate.js";
export * from "./document.js";
export * from "./schemas.js";
export * from "./bundle.js";
