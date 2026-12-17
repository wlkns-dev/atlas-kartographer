/**
 * @module core/model/diagnostics
 * Validation findings (ADR-0011). Validation never throws; it returns a list.
 * @since 0.1.0
 */

import type { AtlasErrorCode } from "../errors.js";

/** Codes that only occur as diagnostics (never thrown). */
export const DIAGNOSTIC_ONLY_CODES = [
  "ATLAS_OBJECT_OUT_OF_BOUNDS",
  "ATLAS_MAP_UNREFERENCED",
  "ATLAS_REF_ORPHANED",
] as const;

export type DiagnosticCode = AtlasErrorCode | (typeof DIAGNOSTIC_ONLY_CODES)[number];
export type Severity = "error" | "warning" | "info";

export interface Diagnostic {
  readonly severity: Severity;
  readonly code: DiagnosticCode;
  readonly message: string;
  /** JSON Pointer into the document named by `file` / `map`. */
  readonly path: string;
  /** Project-relative file, if known. */
  readonly file?: string;
  /** Map the finding belongs to. */
  readonly map?: string;
  /** Id of the affected entity (object, area, region, layer, type …). */
  readonly id?: string;
  /** How to fix it (written for humans and agents). */
  readonly hint?: string;
}

export const hasErrors = (diagnostics: readonly Diagnostic[]): boolean =>
  diagnostics.some((d) => d.severity === "error");

export function countBySeverity(diagnostics: readonly Diagnostic[]): Record<Severity, number> {
  const counts: Record<Severity, number> = { error: 0, warning: 0, info: 0 };
  for (const d of diagnostics) counts[d.severity]++;
  return counts;
}
