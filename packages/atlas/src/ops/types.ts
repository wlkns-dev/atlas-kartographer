/**
 * @module ops/types
 * Serializable operations: the single write path for definitions (ADR-0007).
 * Every operation is plain JSON so that editor (undo/redo), CLI and MCP
 * (batch, dry-run, journal) share one implementation.
 *
 * Patch semantics (`set`): listed keys are replaced; `null` removes an
 * optional key; ids cannot be changed (stable ids, ADR-0009).
 * @since 0.1.0
 */

import type { AtlasErrorJson } from "../core/errors.js";
import type { Diagnostic } from "../core/model/diagnostics.js";
import type {
  Area,
  AreaTypeDefinition,
  Layer,
  MapDefinition,
  MapObject,
  ObjectTypeDefinition,
  ProjectDefinition,
  ProjectState,
  Region,
  Style,
} from "../core/model/types.js";

/** Partial update: optional keys may be set to null to remove them. */
export type Patch<T> = { -readonly [K in keyof T]?: undefined extends T[K] ? Exclude<T[K], undefined> | null : T[K] };

type MapFields = "regions" | "layers" | "objects" | "areas";
/** Map input for `map.create`: lists default to empty, layers to one `default` layer. */
export type MapInput = Omit<MapDefinition, "schemaVersion" | "$schema" | MapFields> &
  Partial<Pick<MapDefinition, MapFields>>;

export type Operation =
  | { readonly op: "project.update"; readonly set: Patch<Pick<ProjectDefinition, "name" | "description" | "metadata">> }
  | { readonly op: "objectType.upsert"; readonly value: ObjectTypeDefinition }
  | { readonly op: "objectType.remove"; readonly id: string }
  | { readonly op: "areaType.upsert"; readonly value: AreaTypeDefinition }
  | { readonly op: "areaType.remove"; readonly id: string }
  | { readonly op: "style.upsert"; readonly id: string; readonly value: Style }
  | { readonly op: "style.remove"; readonly id: string }
  | { readonly op: "map.create"; readonly value: MapInput; readonly file?: string }
  | {
      readonly op: "map.update";
      readonly map: string;
      readonly set: Patch<Pick<MapDefinition, "name" | "description" | "bounds" | "parent" | "metadata">>;
    }
  | { readonly op: "map.remove"; readonly map: string }
  | { readonly op: "region.create"; readonly map: string; readonly value: Region; readonly extendBounds?: boolean }
  | { readonly op: "region.update"; readonly map: string; readonly id: string; readonly set: Patch<Omit<Region, "id">> }
  | { readonly op: "region.remove"; readonly map: string; readonly id: string }
  | { readonly op: "layer.create"; readonly map: string; readonly value: Layer }
  | { readonly op: "layer.update"; readonly map: string; readonly id: string; readonly set: Patch<Omit<Layer, "id">> }
  | { readonly op: "layer.remove"; readonly map: string; readonly id: string }
  | { readonly op: "object.create"; readonly map: string; readonly value: MapObject }
  | {
      readonly op: "object.update";
      readonly map: string;
      readonly id: string;
      readonly set: Patch<Omit<MapObject, "id">>;
    }
  | { readonly op: "object.remove"; readonly map: string; readonly id: string }
  | { readonly op: "area.create"; readonly map: string; readonly value: Area }
  | { readonly op: "area.update"; readonly map: string; readonly id: string; readonly set: Patch<Omit<Area, "id">> }
  | { readonly op: "area.remove"; readonly map: string; readonly id: string };

export type OperationName = Operation["op"];

export type ChangeKind =
  "project" | "objectType" | "areaType" | "style" | "map" | "region" | "layer" | "object" | "area";

export interface Change {
  readonly action: "create" | "update" | "remove";
  readonly kind: ChangeKind;
  /** Map of the entity (absent for project-level entities). */
  readonly map?: string;
  readonly id: string;
  readonly before?: unknown;
  readonly after?: unknown;
}

export interface ApplyOptions {
  /** Echoed in the result; the core is pure either way, callers decide whether to persist. */
  readonly dryRun?: boolean;
  /** "errors" (default): fail if the batch introduces new validation errors. "none": skip validation. */
  readonly validate?: "errors" | "none";
  /** Optimistic lock: fail with ATLAS_REVISION_CONFLICT if the input state has another revision. */
  readonly expectedRevision?: string;
}

export type OperationResult =
  | {
      readonly ok: true;
      readonly dryRun: boolean;
      readonly state: ProjectState;
      readonly changes: readonly Change[];
      /** Operations that undo the whole batch when applied to `state`. */
      readonly inverse: readonly Operation[];
      /** Validation findings of the resulting state (empty with validate: "none"). */
      readonly diagnostics: readonly Diagnostic[];
      readonly revision: string;
      readonly previousRevision: string;
    }
  | {
      readonly ok: false;
      readonly dryRun: boolean;
      readonly error: AtlasErrorJson;
      /** Index of the operation that failed or introduced the first new error, if attributable. */
      readonly failedIndex?: number;
      readonly diagnostics: readonly Diagnostic[];
    };
