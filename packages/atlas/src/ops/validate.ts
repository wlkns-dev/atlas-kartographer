/**
 * @module ops/validate
 * Structural validation of operations and operation batch documents
 * (`*.ops.json`), using the same shapes as operations.schema.json.
 * @since 0.1.0
 */

import type { Diagnostic } from "../core/model/diagnostics.js";
import { validateShape } from "../core/model/shape.js";
import { BATCH_SHAPE, OPERATION_DEFS, OPERATION_SHAPE } from "./formats.js";

function toDiagnostics(issues: ReturnType<typeof validateShape>): Diagnostic[] {
  return issues.map((x) => ({
    severity: "error",
    code: "ATLAS_SCHEMA_INVALID",
    message: x.message,
    path: x.path,
    ...(x.hint !== undefined ? { hint: x.hint } : {}),
  }));
}

/** Validates a single operation; `path` prefixes diagnostic paths. */
export function validateOperation(value: unknown, path = ""): Diagnostic[] {
  return toDiagnostics(validateShape(OPERATION_SHAPE, value, OPERATION_DEFS, path));
}

/** Validates an operation batch document `{ "operations": [...] }`. */
export function validateOperationBatch(value: unknown): Diagnostic[] {
  return toDiagnostics(validateShape(BATCH_SHAPE, value, OPERATION_DEFS, ""));
}
