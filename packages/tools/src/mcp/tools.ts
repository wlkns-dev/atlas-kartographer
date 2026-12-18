/**
 * @module tools/mcp/tools
 * The MCP tools (docs/mcp/MCP-VERTRAG.md). Like the CLI they only
 * translate inputs into API calls or operations (ADR-0007).
 * @since 0.4.0
 */

import {
  AtlasError,
  applyAffine,
  createSeededRandom,
  invertAffine,
  validateOperationBatch,
  type Affine,
  type Change,
  type Diagnostic,
  type Logger,
  type ObjectQuery,
  type Operation,
  type PlacementConstraints,
  type Region,
  type Vec2,
} from "atlas-kartographer";
import { z } from "zod";
import { controlImageProject, previewProject } from "../preview/index.js";
import type { ProjectDirectory } from "../project/index.js";
import { assetSize, atlasFor, exportProjectCopy, initProject, inspectProject, mapOf, uniqueId } from "../workflows.js";
import {
  constraints,
  fromDefinition,
  id,
  placement,
  queryWithin,
  rect,
  updateOf,
  vec2,
  writeOptions,
} from "./schemas.js";

// ---------------------------------------------------------------------------
// types

export interface StoredPreview {
  readonly uri: string;
  readonly name: string;
  readonly mimeType: string;
  readonly data: Uint8Array | string;
}

/** State shared by the tools of one server. */
export interface McpSession {
  readonly root: string;
  readonly readOnly: boolean;
  readonly clock: () => Date;
  readonly logger: Logger;
  /** The project; reloaded first if its files changed on disk. Fails if there is none. */
  project(): Promise<ProjectDirectory>;
  /** Forget the loaded project (after creating one). */
  reset(): void;
  readonly previews: Map<string, StoredPreview>;
}

export interface ToolOutcome {
  readonly result?: unknown;
  readonly revision?: string;
  readonly dryRun?: boolean;
  readonly changes?: readonly Change[];
  readonly diagnostics?: readonly Diagnostic[];
  /** Additional MCP content, e.g. the preview image. */
  readonly content?: readonly ({ type: "image"; data: string; mimeType: string } | { type: "text"; text: string })[];
}

export interface ToolAnnotations {
  readonly readOnlyHint: boolean;
  readonly destructiveHint: boolean;
  readonly idempotentHint: boolean;
}

export interface ToolDefinition {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly input: z.ZodRawShape;
  /** Changes project files (disabled with --read-only). */
  readonly writes: boolean;
  readonly annotations: ToolAnnotations;
  run(session: McpSession, args: Record<string, unknown>): Promise<ToolOutcome>;
}

/** Maximum number of operations per atlas_batch call. */
export const MAX_BATCH_OPERATIONS = 500;
/** Maximum number of previews kept for atlas://previews/{file}. */
export const MAX_STORED_PREVIEWS = 20;

// ---------------------------------------------------------------------------
// helpers

const READ: ToolAnnotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true };
const CREATE: ToolAnnotations = { readOnlyHint: false, destructiveHint: false, idempotentHint: false };
const UPDATE: ToolAnnotations = { readOnlyHint: false, destructiveHint: true, idempotentHint: true };
const DELETE: ToolAnnotations = { readOnlyHint: false, destructiveHint: true, idempotentHint: true };

const invalid = (message: string, hint?: string) =>
  new AtlasError("ATLAS_ARGUMENT_INVALID", message, hint !== undefined ? { hint } : {});

const defined = <T extends Record<string, unknown>>(o: T): Partial<T> =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;

/** Stores a rendered image as resource atlas://previews/{name} and returns it as MCP content. */
function imageOutcome(
  session: McpSession,
  revision: string,
  stem: string,
  r: { readonly svg: string; readonly png?: Uint8Array; readonly file?: string },
): ToolOutcome {
  const format = r.png ? "png" : "svg";
  const name = r.file?.split("/").pop() ?? `${stem}-${session.previews.size + 1}.${format}`.replace(/[^\w.-]/g, "-");
  const uri = `atlas://previews/${name}`;
  session.previews.delete(uri);
  session.previews.set(uri, { uri, name, mimeType: r.png ? "image/png" : "image/svg+xml", data: r.png ?? r.svg });
  while (session.previews.size > MAX_STORED_PREVIEWS) session.previews.delete(session.previews.keys().next().value!);
  const { svg: _svg, png: _png, ...meta } = r;
  void _svg;
  void _png;
  return {
    revision,
    result: { ...meta, resource: uri },
    content: r.png
      ? [{ type: "image", data: Buffer.from(r.png).toString("base64"), mimeType: "image/png" }]
      : [{ type: "text", text: r.svg }],
  };
}

interface WriteArgs {
  readonly dryRun?: boolean;
  readonly expectedRevision?: string;
}

async function applyOps(
  session: McpSession,
  tool: string,
  ops: readonly Operation[],
  args: WriteArgs & { validation?: "errors" | "none" },
  result?: Record<string, unknown>,
): Promise<ToolOutcome> {
  const project = await session.project();
  const r = await project.apply(ops, {
    tool: `mcp:${tool}`,
    ...(args.dryRun !== undefined ? { dryRun: args.dryRun } : {}),
    ...(args.expectedRevision !== undefined ? { expectedRevision: args.expectedRevision } : {}),
    ...(args.validation !== undefined ? { validate: args.validation } : {}),
  });
  if (!r.ok) {
    throw new AtlasError(r.error.code, r.error.message, {
      details: {
        ...(r.error.details as Record<string, unknown> | undefined),
        ...(r.failedIndex !== undefined ? { failedIndex: r.failedIndex } : {}),
        diagnostics: r.diagnostics.filter((d) => d.severity === "error").slice(0, 20),
      },
      ...(r.error.hint !== undefined ? { hint: r.error.hint } : {}),
    });
  }
  return {
    revision: r.revision,
    dryRun: r.dryRun,
    result: { previousRevision: r.previousRevision, files: r.files, ...result },
    changes: r.changes,
    diagnostics: r.diagnostics.filter((d) => d.severity !== "info"),
  };
}

const write = (args: Record<string, unknown>): WriteArgs => args as WriteArgs;

function regionOf(project: ProjectDirectory, mapId: string, regionId: string): Region {
  const region = mapOf(project, mapId).regions.find((r) => r.id === regionId);
  if (!region) {
    throw new AtlasError("ATLAS_REF_UNKNOWN", `Unknown region '${regionId}' on map '${mapId}'`, {
      details: { map: mapId, region: regionId, known: mapOf(project, mapId).regions.map((r) => r.id) },
    });
  }
  return region;
}

interface BackgroundInput {
  readonly asset: string;
  readonly width?: number;
  readonly height?: number;
  readonly opacity?: number;
  readonly placement?: unknown;
}

/** Completes a background: size from the image, placement default "rect" over the region bounds. */
async function background(project: ProjectDirectory, input: BackgroundInput, bounds: unknown) {
  const size =
    input.width !== undefined && input.height !== undefined
      ? { width: input.width, height: input.height }
      : await assetSize(project, input.asset);
  return {
    asset: input.asset,
    ...size,
    ...(input.opacity !== undefined ? { opacity: input.opacity } : {}),
    placement: input.placement ?? { type: "rect", bounds },
  };
}

const backgroundInput = z
  .object({
    asset: z.string().describe("project-relative image path, e.g. assets/sea.png (must exist in the project)"),
    width: z.number().int().min(1).optional().describe("image width in pixels (default: read from the file)"),
    height: z.number().int().min(1).optional(),
    opacity: z.number().min(0).max(1).optional(),
    placement: placement.optional().describe("image → world placement (default: rect over the region bounds)"),
  })
  .strict();

/** Opaque pagination cursor: base64 of the offset. */
const encodeCursor = (offset: number) => Buffer.from(`o:${offset}`).toString("base64url");
function decodeCursor(cursor: string | undefined): number {
  if (cursor === undefined) return 0;
  const m = /^o:(\d+)$/.exec(Buffer.from(cursor, "base64url").toString());
  if (!m) throw invalid("Invalid cursor", "Pass the nextCursor of the previous result unchanged.");
  return Number(m[1]);
}

const coordinateSpaces = ["world", "image", "pixel", "preview"] as const;
type Space = (typeof coordinateSpaces)[number];

// ---------------------------------------------------------------------------
// tools

const viewInput = z
  .union([
    z.literal("map"),
    z.object({ region: id }).strict(),
    z.object({ objects: z.array(id).min(1) }).strict(),
    z.object({ areas: z.array(id).min(1) }).strict(),
    rect,
  ])
  .optional()
  .describe("what to fit: 'map' (default), { region }, { objects }, { areas } or a world rectangle");

export const TOOLS: readonly ToolDefinition[] = [
  {
    name: "atlas_project_create",
    title: "Create project",
    description:
      "Create an Atlas project in the server's project directory (only if it has no project yet). template 'neutral' copies the neutral example archipelago.",
    input: {
      name: z.string().min(1).describe("display name"),
      id: id.optional().describe("project id (default: from the directory name)"),
      template: z.enum(["empty", "neutral"]).optional().describe("empty (default) or neutral"),
    },
    writes: true,
    annotations: CREATE,
    async run(session, args) {
      const r = await initProject(session.root, {
        name: args.name as string,
        ...(args.id !== undefined ? { id: args.id as string } : {}),
        ...(args.template !== undefined ? { template: args.template as "empty" | "neutral" } : {}),
        clock: session.clock,
        tool: "mcp:atlas_project_create",
      });
      session.reset();
      const project = await session.project();
      return { revision: project.revision(), result: { template: r.template, files: r.files } };
    },
  },
  {
    name: "atlas_project_inspect",
    title: "Inspect project",
    description:
      "Overview of the project: maps (bounds, regions, layers, counts), object and area types, styles, revision and a diagnostics summary. Start here.",
    input: {},
    writes: false,
    annotations: READ,
    async run(session) {
      const project = await session.project();
      const { root: _root, ...overview } = inspectProject(project);
      void _root;
      return { revision: project.revision(), result: overview };
    },
  },
  {
    name: "atlas_map_create",
    title: "Create map",
    description:
      "Create a map (own file maps/<id>.map.json). bounds is the world rectangle; without layers the map gets the default layers.",
    input: {
      id,
      name: z.string().min(1),
      bounds: rect.describe("world rectangle"),
      description: z.string().optional(),
      layers: z.array(fromDefinition("layer")).min(1).optional(),
      ...writeOptions,
    },
    writes: true,
    annotations: CREATE,
    run(session, args) {
      const value = defined({
        id: args.id,
        name: args.name,
        bounds: args.bounds,
        description: args.description,
        layers: args.layers,
      });
      return applyOps(session, "atlas_map_create", [{ op: "map.create", value } as unknown as Operation], write(args));
    },
  },
  {
    name: "atlas_map_update",
    title: "Update map",
    description: "Change name, bounds, description, layers or metadata of a map.",
    input: {
      map: id,
      set: z
        .object({
          name: z.string().min(1).optional(),
          bounds: rect.optional(),
          description: z.string().optional(),
          layers: z.array(fromDefinition("layer")).min(1).optional(),
          metadata: fromDefinition("metadata").optional(),
        })
        .strict(),
      ...writeOptions,
    },
    writes: true,
    annotations: UPDATE,
    run(session, args) {
      const op = { op: "map.update", map: args.map, set: args.set };
      return applyOps(session, "atlas_map_update", [op as unknown as Operation], write(args));
    },
  },
  {
    name: "atlas_region_create",
    title: "Create region",
    description:
      "Create a region of a map, optionally with a background image already inside the project. Image size is read from the file; placement defaults to the region bounds.",
    input: {
      map: id,
      id,
      name: z.string().optional().describe("default: id"),
      bounds: rect.optional().describe("default: map bounds"),
      background: backgroundInput.optional(),
      metadata: fromDefinition("metadata").optional(),
      ...writeOptions,
    },
    writes: true,
    annotations: CREATE,
    async run(session, args) {
      const project = await session.project();
      const bounds = args.bounds ?? mapOf(project, args.map as string).bounds;
      const value = defined({
        id: args.id,
        name: args.name ?? args.id,
        bounds,
        background: args.background ? await background(project, args.background as BackgroundInput, bounds) : undefined,
        metadata: args.metadata,
      });
      const op = { op: "region.create", map: args.map, value };
      return applyOps(session, "atlas_region_create", [op as unknown as Operation], write(args));
    },
  },
  {
    name: "atlas_region_update",
    title: "Update region",
    description:
      "Change a region: name, bounds, metadata or the background image (null removes it). A new background without placement keeps the previous placement, or uses the bounds.",
    input: {
      map: id,
      id,
      set: z
        .object({
          name: z.string().optional(),
          bounds: rect.optional(),
          background: z.union([backgroundInput, z.null()]).optional(),
          metadata: fromDefinition("metadata").optional(),
        })
        .strict(),
      ...writeOptions,
    },
    writes: true,
    annotations: UPDATE,
    async run(session, args) {
      const project = await session.project();
      const existing = regionOf(project, args.map as string, args.id as string);
      const set = { ...(args.set as Record<string, unknown>) };
      if (set.background) {
        const input = set.background as BackgroundInput;
        const previous = existing.background;
        set.background = await background(
          project,
          {
            ...input,
            ...(input.placement === undefined && previous ? { placement: previous.placement } : {}),
            ...(input.width === undefined && previous?.asset === input.asset
              ? { width: previous.width, height: previous.height }
              : {}),
          },
          set.bounds ?? existing.bounds,
        );
      }
      const op = { op: "region.update", map: args.map, id: args.id, set };
      return applyOps(session, "atlas_region_update", [op as unknown as Operation], write(args));
    },
  },
  {
    name: "atlas_object_create",
    title: "Create object",
    description:
      "Create a static map object (Point, LineString or Polygon; a route is a LineString). id defaults to <type>-<n>. The type must exist in the project (see atlas_project_inspect).",
    input: {
      map: id,
      object: fromDefinition("mapObject", {
        optional: ["id"],
        description: "the object; geometry in world coordinates",
      }),
      ...writeOptions,
    },
    writes: true,
    annotations: CREATE,
    async run(session, args) {
      const object = { ...(args.object as Record<string, unknown>) };
      object.id ??= uniqueId(await session.project(), args.map as string, object.type as string);
      const op = { op: "object.create", map: args.map, value: object };
      return applyOps(session, "atlas_object_create", [op as unknown as Operation], write(args), { id: object.id });
    },
  },
  {
    name: "atlas_object_update",
    title: "Update object",
    description: "Change properties of a static object; to move it, set a new geometry. null removes label or state.",
    input: {
      map: id,
      id,
      set: updateOf("mapObject", "properties to change"),
      ...writeOptions,
    },
    writes: true,
    annotations: UPDATE,
    run(session, args) {
      const op = { op: "object.update", map: args.map, id: args.id, set: args.set };
      return applyOps(session, "atlas_object_update", [op as unknown as Operation], write(args));
    },
  },
  {
    name: "atlas_object_delete",
    title: "Delete objects",
    description: "Remove static objects (all or nothing).",
    input: { map: id, ids: z.array(id).min(1).max(MAX_BATCH_OPERATIONS), ...writeOptions },
    writes: true,
    annotations: DELETE,
    run(session, args) {
      const ops = (args.ids as string[]).map((i) => ({ op: "object.remove", map: args.map, id: i }));
      return applyOps(session, "atlas_object_delete", ops as unknown as Operation[], write(args));
    },
  },
  {
    name: "atlas_object_query",
    title: "Query objects",
    description:
      "Find objects of a map: by type, layer, region, visibility, text (id or name) and one spatial filter. With a circle filter the results are sorted by distance. Paginated with limit and cursor.",
    input: {
      map: id,
      types: z.array(id).optional(),
      layers: z.array(id).optional(),
      regions: z.array(id).optional(),
      visible: z.boolean().optional(),
      text: z.string().optional(),
      within: queryWithin.optional(),
      mode: z.enum(["intersects", "contains"]).optional().describe("for lines/polygons: default intersects"),
      sort: z.enum(["id", "distance"]).optional(),
      limit: z.number().int().min(1).max(500).optional().describe("page size (default 100)"),
      cursor: z.string().optional().describe("nextCursor of the previous page"),
    },
    writes: false,
    annotations: READ,
    async run(session, args) {
      const project = await session.project();
      const { map, limit, cursor, ...rest } = args as Record<string, unknown> & { map: string };
      const query = defined(rest) as ObjectQuery;
      if (query.within && "circle" in query.within && query.sort === undefined)
        (query as { sort?: string }).sort = "distance";
      const all = atlasFor(project).map(map).objects.query(query);
      const offset = decodeCursor(cursor as string | undefined);
      const size = (limit as number | undefined) ?? 100;
      const page = all.slice(offset, offset + size);
      const next = offset + size < all.length ? encodeCursor(offset + size) : undefined;
      return {
        revision: project.revision(),
        result: { total: all.length, objects: page, ...(next ? { nextCursor: next } : {}) },
      };
    },
  },
  {
    name: "atlas_area_create",
    title: "Create area",
    description:
      "Create an area (Polygon, outer ring first, holes after; rings closed). Areas are used as placement constraints and regions of meaning (land, hazard, …).",
    input: {
      map: id,
      area: fromDefinition("area", { optional: ["id"] }),
      ...writeOptions,
    },
    writes: true,
    annotations: CREATE,
    async run(session, args) {
      const area = { ...(args.area as Record<string, unknown>) };
      area.id ??= uniqueId(await session.project(), args.map as string, area.type as string);
      const op = { op: "area.create", map: args.map, value: area };
      return applyOps(session, "atlas_area_create", [op as unknown as Operation], write(args), { id: area.id });
    },
  },
  {
    name: "atlas_area_update",
    title: "Update area",
    description: "Change properties or the polygon of an area.",
    input: { map: id, id, set: updateOf("area", "properties to change"), ...writeOptions },
    writes: true,
    annotations: UPDATE,
    run(session, args) {
      const op = { op: "area.update", map: args.map, id: args.id, set: args.set };
      return applyOps(session, "atlas_area_update", [op as unknown as Operation], write(args));
    },
  },
  {
    name: "atlas_area_delete",
    title: "Delete areas",
    description: "Remove areas (all or nothing).",
    input: { map: id, ids: z.array(id).min(1).max(MAX_BATCH_OPERATIONS), ...writeOptions },
    writes: true,
    annotations: DELETE,
    run(session, args) {
      const ops = (args.ids as string[]).map((i) => ({ op: "area.remove", map: args.map, id: i }));
      return applyOps(session, "atlas_area_delete", ops as unknown as Operation[], write(args));
    },
  },
  {
    name: "atlas_batch",
    title: "Apply operations",
    description: `Apply up to ${MAX_BATCH_OPERATIONS} operations atomically (all or nothing; later operations see earlier ones). Any operation kind: types, styles, maps, layers, regions, objects, areas. Format: resource atlas://schemas/operations. On failure nothing is written and error.details.failedIndex names the operation.`,
    input: {
      operations: z
        .array(z.object({ op: z.string() }).passthrough())
        .min(1)
        .max(MAX_BATCH_OPERATIONS)
        .describe("operations, e.g. { op: 'object.update', map, id, set }"),
      validation: z
        .enum(["errors", "none"])
        .optional()
        .describe("errors (default): abort if the batch adds validation errors; none: skip validation"),
      ...writeOptions,
    },
    writes: true,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    run(session, args) {
      const diagnostics = validateOperationBatch({ operations: args.operations });
      if (diagnostics.length) {
        const first = diagnostics[0]!;
        throw new AtlasError("ATLAS_SCHEMA_INVALID", `Invalid operations: ${first.message} at ${first.path}`, {
          details: { diagnostics: diagnostics.slice(0, 20) },
          hint: first.hint ?? "See resource atlas://schemas/operations.",
        });
      }
      return applyOps(
        session,
        "atlas_batch",
        args.operations as Operation[],
        args as WriteArgs & { validation?: "errors" | "none" },
      );
    },
  },
  {
    name: "atlas_coords_transform",
    title: "Transform coordinates",
    description:
      "Convert points between world, image (u,v in 0..1), image pixel (of a region's background) and preview pixel coordinates (pass the projection.worldToPixel of an atlas_map_preview result as previewProjection).",
    input: {
      map: id,
      from: z.enum(coordinateSpaces),
      to: z.enum(coordinateSpaces),
      region: id.optional().describe("region with a background image (for image and pixel)"),
      previewProjection: z
        .tuple([z.number(), z.number(), z.number(), z.number(), z.number(), z.number()])
        .optional()
        .describe("worldToPixel affine of a preview (for preview)"),
      points: z.array(vec2).min(1).max(10000),
    },
    writes: false,
    annotations: READ,
    async run(session, args) {
      const project = await session.project();
      const c = atlasFor(project).map(args.map as string).coords;
      const from = args.from as Space;
      const to = args.to as Space;
      const region = args.region as string | undefined;
      const projection = args.previewProjection as Affine | undefined;
      const need = (space: Space) => {
        if ((space === "image" || space === "pixel") && region === undefined)
          throw invalid(`'${space}' coordinates need a region`, "Pass the region whose background image is meant.");
        if (space === "preview" && projection === undefined)
          throw invalid("'preview' coordinates need previewProjection", "Use projection.worldToPixel of the preview.");
      };
      need(from);
      need(to);
      const toWorld = (p: Vec2): Vec2 =>
        from === "world"
          ? p
          : from === "image"
            ? c.imageToWorld(region!, p)
            : from === "pixel"
              ? c.pixelToWorld(region!, p)
              : applyAffine(invertAffine(projection!), p);
      const fromWorld = (p: Vec2): Vec2 =>
        to === "world"
          ? p
          : to === "image"
            ? c.worldToImage(region!, p)
            : to === "pixel"
              ? c.worldToPixel(region!, p)
              : applyAffine(projection!, p);
      const points = (args.points as Vec2[]).map((p) => fromWorld(toWorld(p)));
      return { revision: project.revision(), result: { from, to, points } };
    },
  },
  {
    name: "atlas_position_validate",
    title: "Validate position",
    description: "Check a world position against placement constraints; every constraint is reported with its result.",
    input: { map: id, position: vec2, constraints: constraints.optional() },
    writes: false,
    annotations: READ,
    async run(session, args) {
      const project = await session.project();
      const r = atlasFor(project)
        .map(args.map as string)
        .positions.validate(args.position as Vec2, (args.constraints ?? {}) as PlacementConstraints);
      return { revision: project.revision(), result: r };
    },
  },
  {
    name: "atlas_position_random",
    title: "Random positions",
    description:
      "Valid random world positions for the constraints. Deterministic: the same seed and project give the same positions. Exhausted draws report rejectedBy (which constraint rejected how often).",
    input: {
      map: id,
      seed: z.union([z.number().int(), z.string()]).describe("seed (number or text)"),
      count: z.number().int().min(1).max(1000).optional().describe("default 1"),
      constraints: constraints.optional(),
      maxAttempts: z.number().int().min(1).max(100000).optional().describe("candidates per position (default 1000)"),
      minSpacing: z.number().min(0).optional().describe("distance between the new positions"),
    },
    writes: false,
    annotations: READ,
    async run(session, args) {
      const project = await session.project();
      const results = atlasFor(project)
        .map(args.map as string)
        .positions.randomMany(
          (args.count as number | undefined) ?? 1,
          (args.constraints ?? {}) as PlacementConstraints,
          {
            random: createSeededRandom(args.seed as number | string),
            ...(args.maxAttempts !== undefined ? { maxAttempts: args.maxAttempts as number } : {}),
            ...(args.minSpacing !== undefined ? { minSpacing: args.minSpacing as number } : {}),
          },
        );
      return {
        revision: project.revision(),
        result: { seed: args.seed, ok: results.every((r) => r.ok), results },
      };
    },
  },
  {
    name: "atlas_validate",
    title: "Validate project",
    description: "Full validation report (errors, warnings, info) with paths, messages and hints.",
    input: { strict: z.boolean().optional().describe("warnings also make valid false") },
    writes: false,
    annotations: READ,
    async run(session, args) {
      const project = await session.project();
      const diagnostics = project.diagnostics();
      const errors = diagnostics.filter((d) => d.severity === "error").length;
      const warnings = diagnostics.filter((d) => d.severity === "warning").length;
      return {
        revision: project.revision(),
        result: { valid: errors === 0 && (!args.strict || warnings === 0), errors, warnings },
        diagnostics,
      };
    },
  },
  {
    name: "atlas_map_preview",
    title: "Preview map",
    description:
      "Render a PNG (or SVG) preview of a map or a part of it, returned as image. Options: grid with world coordinates, ids, areas, numbered diagnostic markers. projection.worldToPixel/pixelToWorld convert between world and preview pixels. Saved under .atlas/previews/ and as resource atlas://previews/{file}.",
    input: {
      map: id,
      view: viewInput,
      width: z.number().int().min(16).max(4096).optional().describe("pixels (default 1000)"),
      height: z.number().int().min(16).max(4096).optional(),
      layers: z.array(id).optional(),
      grid: z.union([z.boolean(), z.number().positive()]).optional().describe("true: automatic step, number: step"),
      ids: z.boolean().optional(),
      areas: z.boolean().optional(),
      diagnostics: z.boolean().optional().describe("mark validation findings with numbered badges"),
      format: z.enum(["png", "svg"]).optional(),
    },
    writes: false,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    async run(session, args) {
      const project = await session.project();
      const { diagnostics, view, ...rest } = args as Record<string, unknown>;
      const r = await previewProject(project, {
        ...(defined(rest) as { map: string }),
        ...(view !== undefined ? { view: view as "map" } : {}),
        diagnostics: diagnostics === true ? project.diagnostics() : false,
        save: !session.readOnly,
      });
      return imageOutcome(session, project.revision(), String(args.map), r);
    },
  },
  {
    name: "atlas_control_image",
    title: "Control image",
    description:
      "Render a control image of a map or a part of it without labels, markers, styles or backgrounds: 'mask' (selected shapes white on black), 'lines' (outlines and lines) or 'segments' (one colour per type, legend in the result). Any pixel size and aspect ratio; fit decides how the section fills it. worldBounds/placement give the world rectangle the image covers, so a picture generated from it (e.g. with ControlNet) can be added as region background with that placement. Saved under .atlas/previews/ and as resource atlas://previews/{file}.",
    input: {
      map: id,
      kind: z.enum(["mask", "lines", "segments"]).optional().describe("mask (default), lines or segments"),
      view: viewInput,
      width: z
        .number()
        .int()
        .min(1)
        .max(8192)
        .optional()
        .describe("pixels; one side given: the other follows the section"),
      height: z.number().int().min(1).max(8192).optional(),
      fit: z
        .enum(["contain", "cover", "stretch"])
        .optional()
        .describe("with width and height: contain (default, letterbox), cover (crop) or stretch (distort)"),
      areaTypes: z.array(id).optional().describe("area types to draw, later on top (default: all on the map)"),
      objectTypes: z.array(id).optional().describe("object types to draw: polygons and lines, never points"),
      lineWidth: z.number().positive().max(256).optional().describe("pixels (default 2)"),
      invert: z.boolean().optional().describe("mask/lines: black on white"),
      antialias: z.boolean().optional().describe("default: only for lines"),
      colors: z
        .record(z.string(), z.string().regex(/^#[0-9a-fA-F]{6}$/))
        .optional()
        .describe("segments: type → #rrggbb"),
      background: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional()
        .describe("segments: background (default #000000)"),
      format: z.enum(["png", "svg"]).optional(),
    },
    writes: false,
    annotations: READ,
    async run(session, args) {
      const project = await session.project();
      const { view, ...rest } = args as Record<string, unknown>;
      const r = await controlImageProject(project, {
        ...(defined(rest) as { map: string }),
        ...(view !== undefined ? { view: view as "map" } : {}),
        save: !session.readOnly,
      });
      return imageOutcome(session, project.revision(), `${String(args.map)}-${r.kind}`, r);
    },
  },
  {
    name: "atlas_export",
    title: "Export",
    description:
      "Export under exports/ only: a bundle (one JSON file, assets optionally embedded) or a canonical project copy. Existing files need overwrite: true.",
    input: {
      format: z.enum(["bundle", "project"]).optional().describe("bundle (default) or project"),
      target: z
        .string()
        .optional()
        .describe("under exports/ (default: exports/<project id>.bundle.json or exports/<project id>)"),
      embedAssets: z.boolean().optional().describe("bundle: embed images as data URIs"),
      overwrite: z.boolean().optional(),
      dryRun: z.boolean().optional(),
    },
    writes: true,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    async run(session, args) {
      const project = await session.project();
      const tool = "mcp:atlas_export";
      const dryRun = args.dryRun === true;
      if (args.format === "project") {
        const r = await exportProjectCopy(project, {
          ...(args.target !== undefined ? { target: args.target as string } : {}),
          overwrite: args.overwrite === true,
          dryRun,
          tool,
          clock: session.clock,
        });
        return { revision: project.revision(), dryRun, result: r };
      }
      const r = await project.exportBundle({
        file: (args.target as string | undefined) ?? `exports/${project.state().project.id}.bundle.json`,
        embedAssets: args.embedAssets === true,
        overwrite: args.overwrite === true,
        dryRun,
        tool,
      });
      return { revision: project.revision(), dryRun, result: r };
    },
  },
];
