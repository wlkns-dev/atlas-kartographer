/**
 * @module core/errors
 * Structured error type and the public catalogue of Atlas error codes (ADR-0011).
 * Error codes are part of the public API: never rename or reuse a code.
 * @since 0.1.0
 */

export const ATLAS_ERROR_CODES = [
  "ATLAS_ARGUMENT_INVALID",
  "ATLAS_SCHEMA_INVALID",
  "ATLAS_SCHEMA_VERSION_UNSUPPORTED",
  "ATLAS_ID_INVALID",
  "ATLAS_ID_DUPLICATE",
  "ATLAS_REF_UNKNOWN",
  "ATLAS_MAP_UNKNOWN",
  "ATLAS_OBJECT_UNKNOWN",
  "ATLAS_OBJECT_STATIC_IMMUTABLE",
  "ATLAS_GEOMETRY_INVALID",
  "ATLAS_GEOMETRY_TYPE_NOT_ALLOWED",
  "ATLAS_REGION_PLACEMENT_SINGULAR",
  "ATLAS_PLACEMENT_EXHAUSTED",
  "ATLAS_REVISION_CONFLICT",
  "ATLAS_VALIDATION_FAILED",
  "ATLAS_ASSET_MISSING",
  "ATLAS_ASSET_PATH_INVALID",
  "ATLAS_PATH_OUTSIDE_PROJECT",
  "ATLAS_WRITE_WOULD_OVERWRITE",
  "ATLAS_INTERNAL",
] as const;

export type AtlasErrorCode = (typeof ATLAS_ERROR_CODES)[number];

/** Plain JSON form of an error, used by operation results, CLI and MCP. */
export interface AtlasErrorJson {
  code: AtlasErrorCode;
  message: string;
  details?: Record<string, unknown>;
  hint?: string;
}

export interface AtlasErrorOptions {
  details?: Record<string, unknown>;
  hint?: string;
  cause?: unknown;
}

export class AtlasError extends Error {
  override readonly name = "AtlasError";
  readonly code: AtlasErrorCode;
  readonly details: Record<string, unknown> | undefined;
  readonly hint: string | undefined;

  constructor(code: AtlasErrorCode, message: string, options: AtlasErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.code = code;
    this.details = options.details;
    this.hint = options.hint;
  }

  toJSON(): AtlasErrorJson {
    const json: AtlasErrorJson = { code: this.code, message: this.message };
    if (this.details !== undefined) json.details = this.details;
    if (this.hint !== undefined) json.hint = this.hint;
    return json;
  }
}

export function isAtlasError(value: unknown): value is AtlasError {
  return value instanceof AtlasError;
}

export function isAtlasErrorCode(value: unknown): value is AtlasErrorCode {
  return typeof value === "string" && (ATLAS_ERROR_CODES as readonly string[]).includes(value);
}

/**
 * Converts any thrown value into AtlasErrorJson. Unknown errors become
 * ATLAS_INTERNAL so that interfaces never leak arbitrary error shapes.
 */
export function toAtlasErrorJson(error: unknown): AtlasErrorJson {
  if (isAtlasError(error)) return error.toJSON();
  const message = error instanceof Error ? error.message : String(error);
  return { code: "ATLAS_INTERNAL", message };
}
