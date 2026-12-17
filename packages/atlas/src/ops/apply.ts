/**
 * @module ops/apply
 * `applyOperations`: applies a batch of operations atomically (ADR-0007).
 *
 * - Pure: the input state is never modified; a new state is returned.
 * - All or nothing: the batch runs on a copy. Any failing operation, or new
 *   validation errors in the result, reject the whole batch.
 * - Pre-existing validation errors do not block a batch (so broken projects
 *   can be repaired step by step), but are reported.
 * - Each successful result carries the changes, the inverse operations
 *   (undo) and old/new content revisions.
 * @since 0.1.0
 */

import { AtlasError, isAtlasError, toAtlasErrorJson, type AtlasErrorCode } from "../core/errors.js";
import { rectUnion, type Rect } from "../core/geometry/vec.js";
import type { Diagnostic } from "../core/model/diagnostics.js";
import type { ProjectState } from "../core/model/types.js";
import { validateProject } from "../core/model/validate.js";
import { computeRevision } from "./revision.js";
import { validateOperation } from "./validate.js";
import type { ApplyOptions, Change, ChangeKind, Operation, OperationResult } from "./types.js";

type Json = Record<string, unknown>;
interface Entity extends Json {
  id: string;
}
interface DraftMap extends Json {
  id: string;
  bounds: Rect;
  regions: Entity[];
  layers: Entity[];
  objects: Entity[];
  areas: Entity[];
}
interface DraftProject extends Json {
  id: string;
  maps: { id: string; file: string }[];
  objectTypes?: Entity[];
  areaTypes?: Entity[];
  styles?: Record<string, Json>;
}
interface Draft {
  project: DraftProject;
  maps: DraftMap[];
}
interface StepResult {
  changes: Change[];
  inverse: Operation[];
  /** Keys of touched entities for error attribution: "project", "map:<m>", "map:<m>:<id>". */
  touched: string[];
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function applyOperations(
  state: ProjectState,
  operations: readonly Operation[],
  options: ApplyOptions = {},
): OperationResult {
  const dryRun = options.dryRun ?? false;
  const fail = (error: AtlasError, failedIndex?: number, diagnostics: readonly Diagnostic[] = []): OperationResult => ({
    ok: false,
    dryRun,
    error: error.toJSON(),
    ...(failedIndex !== undefined ? { failedIndex } : {}),
    diagnostics,
  });

  const previousRevision = computeRevision(state);
  if (options.expectedRevision !== undefined && options.expectedRevision !== previousRevision) {
    return fail(
      new AtlasError("ATLAS_REVISION_CONFLICT", "The project was changed in the meantime", {
        details: { expected: options.expectedRevision, actual: previousRevision },
        hint: "Reload the project and repeat the operation.",
      }),
    );
  }

  for (let i = 0; i < operations.length; i++) {
    const diagnostics = validateOperation(operations[i], `/operations/${i}`);
    if (diagnostics.length > 0) {
      const first = diagnostics[0]!;
      return fail(
        new AtlasError("ATLAS_SCHEMA_INVALID", `Operation ${i} is invalid: ${first.message}`, {
          details: { path: first.path },
          ...(first.hint !== undefined ? { hint: first.hint } : {}),
        }),
        i,
        diagnostics,
      );
    }
  }

  const validate = options.validate ?? "errors";
  const draft: Draft = {
    project: clone(state.project) as unknown as DraftProject,
    maps: clone(state.maps) as unknown as DraftMap[],
  };
  const changes: Change[] = [];
  const inverses: Operation[][] = [];
  const touched: string[][] = [];

  for (let i = 0; i < operations.length; i++) {
    try {
      const r = HANDLERS[operations[i]!.op](draft, operations[i]! as never);
      changes.push(...r.changes);
      inverses.push(r.inverse);
      touched.push(r.touched);
    } catch (e) {
      if (isAtlasError(e)) return fail(e, i);
      const json = toAtlasErrorJson(e);
      return fail(new AtlasError("ATLAS_INTERNAL", json.message, { cause: e }), i);
    }
  }

  const next = draft as unknown as ProjectState;
  let diagnostics: Diagnostic[] = [];
  if (validate === "errors") {
    const key = (d: Diagnostic) => `${d.code}|${d.map ?? ""}|${d.id ?? ""}|${d.message}`;
    const before = new Set(
      validateProject(state)
        .filter((d) => d.severity === "error")
        .map(key),
    );
    diagnostics = validateProject(next);
    const introduced = diagnostics.filter((d) => d.severity === "error" && !before.has(key(d)));
    if (introduced.length > 0) {
      const indices = introduced.map((d) => attribute(d, touched)).filter((x): x is number => x !== undefined);
      const first = introduced[0]!;
      return fail(
        new AtlasError(
          "ATLAS_VALIDATION_FAILED",
          `Operations would introduce ${introduced.length} validation error(s): ${first.message}`,
          {
            details: { errors: introduced.slice(0, 20) },
            ...(first.hint !== undefined ? { hint: first.hint } : {}),
          },
        ),
        indices.length ? Math.min(...indices) : undefined,
        introduced,
      );
    }
  }

  return {
    ok: true,
    dryRun,
    state: next,
    changes,
    inverse: inverses.reverse().flat(),
    diagnostics,
    revision: computeRevision(next),
    previousRevision,
  };
}

/**
 * Last operation that touched the diagnosed entity, else the project
 * (project-level changes such as removed types break map content), else its map.
 */
function attribute(d: Diagnostic, touched: readonly string[][]): number | undefined {
  const candidates = d.map === undefined ? ["project"] : [`map:${d.map}:${d.id ?? ""}`, "project", `map:${d.map}`];
  for (const c of candidates) {
    for (let i = touched.length - 1; i >= 0; i--) if (touched[i]!.includes(c)) return i;
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// helpers

function notFound(code: AtlasErrorCode, what: string, id: string, known: readonly string[]): AtlasError {
  return new AtlasError(code, `Unknown ${what} '${id}'`, {
    details: { id },
    ...(known.length ? { hint: `Known: ${known.slice(0, 20).join(", ")}` } : {}),
  });
}

function getMap(d: Draft, id: string): DraftMap {
  const m = d.maps.find((x) => x.id === id);
  if (!m)
    throw notFound(
      "ATLAS_MAP_UNKNOWN",
      "map",
      id,
      d.maps.map((x) => x.id),
    );
  return m;
}

/** Applies a patch in place; returns the inverse patch (empty if nothing changed). */
function applyPatch(target: Json, set: Json): Json {
  const inverse: Json = {};
  for (const [k, v] of Object.entries(set)) {
    const prev = Object.hasOwn(target, k) ? target[k] : undefined;
    if (same(prev, v === null ? undefined : v)) continue;
    inverse[k] = prev === undefined ? null : clone(prev);
    if (v === null) delete target[k];
    else target[k] = clone(v);
  }
  return inverse;
}

type ListName = "regions" | "layers" | "objects" | "areas";
const ENTITY: Record<string, { list: ListName; kind: ChangeKind; missing: AtlasErrorCode }> = {
  region: { list: "regions", kind: "region", missing: "ATLAS_REF_UNKNOWN" },
  layer: { list: "layers", kind: "layer", missing: "ATLAS_REF_UNKNOWN" },
  object: { list: "objects", kind: "object", missing: "ATLAS_OBJECT_UNKNOWN" },
  area: { list: "areas", kind: "area", missing: "ATLAS_REF_UNKNOWN" },
};

function createEntity(d: Draft, name: string, mapId: string, value: Json): StepResult {
  const { list, kind } = ENTITY[name]!;
  const map = getMap(d, mapId);
  const id = value.id as string;
  if (map[list].some((e) => e.id === id)) {
    throw new AtlasError("ATLAS_ID_DUPLICATE", `A ${kind} with id '${id}' already exists in map '${mapId}'`, {
      details: { map: mapId, id },
      hint: `Use ${name}.update to change it or choose another id.`,
    });
  }
  map[list].push(clone(value) as Entity);
  return {
    changes: [{ action: "create", kind, map: mapId, id, after: clone(value) }],
    inverse: [{ op: `${name}.remove`, map: mapId, id } as unknown as Operation],
    touched: [`map:${mapId}`, `map:${mapId}:${id}`],
  };
}

function updateEntity(d: Draft, name: string, mapId: string, id: string, set: Json): StepResult {
  const { list, kind, missing } = ENTITY[name]!;
  const map = getMap(d, mapId);
  const entity = map[list].find((e) => e.id === id);
  if (!entity)
    throw notFound(
      missing,
      `${kind} in map '${mapId}':`,
      id,
      map[list].map((e) => e.id),
    );
  const before = clone(entity);
  const inv = applyPatch(entity, set);
  const touched = [`map:${mapId}`, `map:${mapId}:${id}`];
  if (Object.keys(inv).length === 0) return { changes: [], inverse: [], touched };
  return {
    changes: [{ action: "update", kind, map: mapId, id, before, after: clone(entity) }],
    inverse: [{ op: `${name}.update`, map: mapId, id, set: inv } as unknown as Operation],
    touched,
  };
}

function removeEntity(d: Draft, name: string, mapId: string, id: string): StepResult {
  const { list, kind, missing } = ENTITY[name]!;
  const map = getMap(d, mapId);
  const index = map[list].findIndex((e) => e.id === id);
  if (index < 0)
    throw notFound(
      missing,
      `${kind} in map '${mapId}':`,
      id,
      map[list].map((e) => e.id),
    );
  const [before] = map[list].splice(index, 1);
  return {
    changes: [{ action: "remove", kind, map: mapId, id, before }],
    inverse: [{ op: `${name}.create`, map: mapId, value: before } as unknown as Operation],
    touched: [`map:${mapId}`, `map:${mapId}:${id}`],
  };
}

function upsertType(
  d: Draft,
  listName: "objectTypes" | "areaTypes",
  kind: ChangeKind,
  op: string,
  value: Entity,
): StepResult {
  const list = (d.project[listName] ??= []);
  const index = list.findIndex((t) => t.id === value.id);
  if (index >= 0) {
    const before = list[index]!;
    if (same(before, value)) return { changes: [], inverse: [], touched: ["project"] };
    list[index] = clone(value);
    return {
      changes: [{ action: "update", kind, id: value.id, before, after: clone(value) }],
      inverse: [{ op: `${op}.upsert`, value: before } as unknown as Operation],
      touched: ["project"],
    };
  }
  list.push(clone(value));
  return {
    changes: [{ action: "create", kind, id: value.id, after: clone(value) }],
    inverse: [{ op: `${op}.remove`, id: value.id } as unknown as Operation],
    touched: ["project"],
  };
}

function removeType(
  d: Draft,
  listName: "objectTypes" | "areaTypes",
  kind: ChangeKind,
  op: string,
  id: string,
): StepResult {
  const list = d.project[listName] ?? [];
  const index = list.findIndex((t) => t.id === id);
  if (index < 0)
    throw notFound(
      "ATLAS_REF_UNKNOWN",
      kind === "objectType" ? "object type" : "area type",
      id,
      list.map((t) => t.id),
    );
  const [before] = list.splice(index, 1);
  return {
    changes: [{ action: "remove", kind, id, before }],
    inverse: [{ op: `${op}.upsert`, value: before } as unknown as Operation],
    touched: ["project"],
  };
}

type Handlers = { [K in Operation["op"]]: (d: Draft, op: Extract<Operation, { op: K }>) => StepResult };

const HANDLERS: Handlers = {
  "project.update": (d, op) => {
    const before = clone(d.project);
    const inv = applyPatch(d.project, op.set as Json);
    if (Object.keys(inv).length === 0) return { changes: [], inverse: [], touched: ["project"] };
    return {
      changes: [
        {
          action: "update",
          kind: "project",
          id: d.project.id,
          before: pickProject(before),
          after: pickProject(d.project),
        },
      ],
      inverse: [{ op: "project.update", set: inv } as unknown as Operation],
      touched: ["project"],
    };
  },
  "objectType.upsert": (d, op) =>
    upsertType(d, "objectTypes", "objectType", "objectType", op.value as unknown as Entity),
  "objectType.remove": (d, op) => removeType(d, "objectTypes", "objectType", "objectType", op.id),
  "areaType.upsert": (d, op) => upsertType(d, "areaTypes", "areaType", "areaType", op.value as unknown as Entity),
  "areaType.remove": (d, op) => removeType(d, "areaTypes", "areaType", "areaType", op.id),
  "style.upsert": (d, op) => {
    const styles = (d.project.styles ??= {});
    const before = styles[op.id];
    if (same(before, op.value)) return { changes: [], inverse: [], touched: ["project"] };
    styles[op.id] = clone(op.value) as Json;
    return {
      changes: [
        {
          action: before ? "update" : "create",
          kind: "style",
          id: op.id,
          ...(before ? { before } : {}),
          after: clone(op.value),
        },
      ],
      inverse: [
        before
          ? ({ op: "style.upsert", id: op.id, value: before } as unknown as Operation)
          : { op: "style.remove", id: op.id },
      ],
      touched: ["project"],
    };
  },
  "style.remove": (d, op) => {
    const styles = d.project.styles ?? {};
    const before = styles[op.id];
    if (!before) throw notFound("ATLAS_REF_UNKNOWN", "style", op.id, Object.keys(styles));
    delete styles[op.id];
    return {
      changes: [{ action: "remove", kind: "style", id: op.id, before }],
      inverse: [{ op: "style.upsert", id: op.id, value: before } as unknown as Operation],
      touched: ["project"],
    };
  },
  "map.create": (d, op) => {
    const v = op.value;
    if (d.maps.some((m) => m.id === v.id) || d.project.maps.some((m) => m.id === v.id)) {
      throw new AtlasError("ATLAS_ID_DUPLICATE", `A map with id '${v.id}' already exists`, { details: { id: v.id } });
    }
    const file = op.file ?? `maps/${v.id}.map.json`;
    if (d.project.maps.some((m) => m.file === file)) {
      throw new AtlasError("ATLAS_ID_DUPLICATE", `Map file '${file}' is already used`, {
        details: { file },
        hint: "Pass another 'file'.",
      });
    }
    const map = clone({
      schemaVersion: 1,
      ...v,
      regions: v.regions ?? [],
      layers: v.layers ?? [{ id: "default", name: "Default", order: 0 }],
      objects: v.objects ?? [],
      areas: v.areas ?? [],
    }) as unknown as DraftMap;
    d.maps.push(map);
    d.project.maps.push({ id: v.id, file });
    return {
      changes: [{ action: "create", kind: "map", id: v.id, after: clone(map) }],
      inverse: [{ op: "map.remove", map: v.id }],
      touched: ["project", `map:${v.id}`],
    };
  },
  "map.update": (d, op) => {
    const map = getMap(d, op.map);
    const before = mapHeader(map);
    const inv = applyPatch(map, op.set as Json);
    if (Object.keys(inv).length === 0) return { changes: [], inverse: [], touched: [`map:${op.map}`] };
    return {
      changes: [{ action: "update", kind: "map", id: op.map, before, after: mapHeader(map) }],
      inverse: [{ op: "map.update", map: op.map, set: inv } as unknown as Operation],
      touched: [`map:${op.map}`],
    };
  },
  "map.remove": (d, op) => {
    const index = d.maps.findIndex((m) => m.id === op.map);
    if (index < 0)
      throw notFound(
        "ATLAS_MAP_UNKNOWN",
        "map",
        op.map,
        d.maps.map((m) => m.id),
      );
    const [before] = d.maps.splice(index, 1);
    const refIndex = d.project.maps.findIndex((r) => r.id === op.map);
    const file = refIndex >= 0 ? d.project.maps.splice(refIndex, 1)[0]!.file : undefined;
    const value = { ...before! } as Json;
    delete value.schemaVersion;
    delete value.$schema;
    return {
      changes: [{ action: "remove", kind: "map", id: op.map, before }],
      inverse: [{ op: "map.create", value, ...(file !== undefined ? { file } : {}) } as unknown as Operation],
      touched: ["project", `map:${op.map}`],
    };
  },
  "region.create": (d, op) => {
    const result = createEntity(d, "region", op.map, op.value as unknown as Json);
    if (op.extendBounds === false) return result;
    const map = getMap(d, op.map);
    const extended = rectUnion(map.bounds, op.value.bounds);
    if (same(extended, map.bounds)) return result;
    const before = mapHeader(map);
    const previous = map.bounds;
    map.bounds = extended;
    result.changes.push({ action: "update", kind: "map", id: op.map, before, after: mapHeader(map) });
    // Undo restores the bounds after removing the region (inverse lists are applied in order).
    result.inverse.push({ op: "map.update", map: op.map, set: { bounds: previous } });
    return result;
  },
  "region.update": (d, op) => updateEntity(d, "region", op.map, op.id, op.set as Json),
  "region.remove": (d, op) => removeEntity(d, "region", op.map, op.id),
  "layer.create": (d, op) => createEntity(d, "layer", op.map, op.value as unknown as Json),
  "layer.update": (d, op) => updateEntity(d, "layer", op.map, op.id, op.set as Json),
  "layer.remove": (d, op) => removeEntity(d, "layer", op.map, op.id),
  "object.create": (d, op) => createEntity(d, "object", op.map, op.value as unknown as Json),
  "object.update": (d, op) => updateEntity(d, "object", op.map, op.id, op.set as Json),
  "object.remove": (d, op) => removeEntity(d, "object", op.map, op.id),
  "area.create": (d, op) => createEntity(d, "area", op.map, op.value as unknown as Json),
  "area.update": (d, op) => updateEntity(d, "area", op.map, op.id, op.set as Json),
  "area.remove": (d, op) => removeEntity(d, "area", op.map, op.id),
};

function pickProject(p: Json): Json {
  const { name, description, metadata } = p;
  return clone({ name, description, metadata });
}

/** Map fields without its entity lists (for compact change records). */
function mapHeader(m: DraftMap): Json {
  const { regions: _r, layers: _l, objects: _o, areas: _a, ...rest } = m;
  return clone(rest);
}
