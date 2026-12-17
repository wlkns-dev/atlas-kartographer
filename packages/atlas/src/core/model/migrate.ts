/**
 * @module core/model/migrate
 * Schema-version migrations (ADR-0009). A migration upgrades a document from
 * version n to n+1 and must be pure. Schema version 1 is the first version,
 * so the registry is empty; the mechanism is tested with injected steps.
 * @since 0.1.0
 */

import { AtlasError } from "../errors.js";
import { SCHEMA_VERSION } from "../version.js";
import type { DocumentKind } from "./formats.js";

export type JsonDocument = Record<string, unknown>;
export type Migration = (doc: JsonDocument) => JsonDocument;
/** `registry[kind][n]` upgrades a document of version n to n+1. */
export type MigrationRegistry = Readonly<Partial<Record<DocumentKind, Readonly<Record<number, Migration>>>>>;

export const MIGRATIONS: MigrationRegistry = {};

export interface MigrationResult {
  readonly value: JsonDocument;
  readonly from: number;
  readonly to: number;
}

export function migrateDocument(
  kind: DocumentKind,
  input: unknown,
  registry: MigrationRegistry = MIGRATIONS,
  target: number = SCHEMA_VERSION,
): MigrationResult {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new AtlasError("ATLAS_SCHEMA_INVALID", `A ${kind} document must be a JSON object`);
  }
  const version = (input as JsonDocument).schemaVersion;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    throw new AtlasError("ATLAS_SCHEMA_INVALID", "Missing or invalid 'schemaVersion'", {
      details: { schemaVersion: version },
      hint: `Add "schemaVersion": ${target}.`,
    });
  }
  if (version > target) {
    throw new AtlasError(
      "ATLAS_SCHEMA_VERSION_UNSUPPORTED",
      `Schema version ${version} is newer than supported version ${target}`,
      {
        details: { schemaVersion: version, supported: target },
        hint: "Update Atlas to read this file.",
      },
    );
  }
  // Work on a copy so callers' data is never modified.
  let doc = JSON.parse(JSON.stringify(input)) as JsonDocument;
  for (let v = version; v < target; v++) {
    const step = registry[kind]?.[v];
    if (!step) {
      throw new AtlasError(
        "ATLAS_SCHEMA_VERSION_UNSUPPORTED",
        `No migration for ${kind} from version ${v} to ${v + 1}`,
        {
          details: { from: v, to: v + 1 },
        },
      );
    }
    doc = { ...step(doc), schemaVersion: v + 1 };
  }
  return { value: doc, from: version, to: target };
}
