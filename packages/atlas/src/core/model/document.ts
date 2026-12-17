/**
 * @module core/model/document
 * Reading documents from text or unknown JSON: parse → migrate → validate.
 * Used by loaders in the library, tools and editor.
 * @since 0.1.0
 */

import { isAtlasError } from "../errors.js";
import type { Diagnostic } from "./diagnostics.js";
import type { DocumentKind } from "./formats.js";
import { migrateDocument, type MigrationRegistry } from "./migrate.js";
import type { AtlasBundle } from "./bundle.js";
import type { MapDefinition, ProjectDefinition, RuntimeState } from "./types.js";
import { validateDocument } from "./validate.js";

export interface DocumentTypes {
  project: ProjectDefinition;
  map: MapDefinition;
  runtimeState: RuntimeState;
  bundle: AtlasBundle;
}

export type ReadResult<K extends DocumentKind> =
  | {
      readonly ok: true;
      readonly value: DocumentTypes[K];
      readonly migratedFrom?: number;
      readonly diagnostics: readonly Diagnostic[];
    }
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };

/**
 * Parses (if text), migrates and structurally validates a document.
 * Never throws for bad input; all problems are reported as diagnostics.
 */
export function readDocument<K extends DocumentKind>(
  kind: K,
  input: string | unknown,
  options: { file?: string; registry?: MigrationRegistry } = {},
): ReadResult<K> {
  const ctx = options.file !== undefined ? { file: options.file } : {};
  let json: unknown = input;
  if (typeof input === "string") {
    try {
      json = JSON.parse(input);
    } catch (e) {
      return {
        ok: false,
        diagnostics: [
          {
            severity: "error",
            code: "ATLAS_SCHEMA_INVALID",
            message: `Invalid JSON: ${(e as Error).message}`,
            path: "",
            ...ctx,
          },
        ],
      };
    }
  }
  let migrated;
  try {
    migrated = migrateDocument(kind, json, options.registry);
  } catch (e) {
    if (!isAtlasError(e)) throw e;
    return {
      ok: false,
      diagnostics: [
        {
          severity: "error",
          code: e.code,
          message: e.message,
          path: "/schemaVersion",
          ...ctx,
          ...(e.hint ? { hint: e.hint } : {}),
        },
      ],
    };
  }
  const diagnostics = validateDocument(kind, migrated.value, ctx);
  if (diagnostics.length > 0) return { ok: false, diagnostics };
  return {
    ok: true,
    value: migrated.value as unknown as DocumentTypes[K],
    diagnostics: [],
    ...(migrated.from !== migrated.to ? { migratedFrom: migrated.from } : {}),
  };
}
