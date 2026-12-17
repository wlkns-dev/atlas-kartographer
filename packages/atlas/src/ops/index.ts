/**
 * @module ops
 * Operations: the single write path for map definitions (ADR-0007).
 * May depend on core and runtime.
 * @since 0.1.0
 */

export * from "./types.js";
export { applyOperations } from "./apply.js";
export { opsSelfTest } from "./selftest.js";
export { computeRevision } from "./revision.js";
export { validateOperation, validateOperationBatch } from "./validate.js";
export { generateOperationsSchema, OPERATIONS_SCHEMA_FILE } from "./formats.js";
