/**
 * @module tools/cli/commands
 * The `atlas` commands (docs/design/CLI.md). Each command only translates
 * arguments into API calls or operations (ADR-0007); no domain logic here.
 * @since 0.4.0
 */

import { mkdir, readdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import {
  AtlasError,
  ATLAS_VERSION,
  createSeededRandom,
  readDocument,
  selfTest,
  validateOperationBatch,
  type Area,
  type Change,
  type Diagnostic,
  type Geometry,
  type MapObject,
  type ObjectQuery,
  type Operation,
  type PlacementConstraints,
  type Placement,
  type PolygonGeometry,
  type Region,
  type RuntimeState,
  type Vec2,
} from "atlas-kartographer";
import type { Logger } from "atlas-kartographer";
import { controlImageProject, previewProject } from "../preview/index.js";
import {
  CONTROL_FITS,
  CONTROL_KINDS,
  type ControlFit,
  type ControlKind,
  type FitTarget,
} from "atlas-kartographer/renderer";
import { assetSize, atlasFor, exportProjectCopy, initProject, inspectProject, mapOf, uniqueId } from "../workflows.js";
import { hashFile, writeFileAtomic, writeProjectFromBundle, type ProjectDirectory } from "../project/index.js";
import {
  parseBool,
  parseJsonArg,
  parseList,
  parseMeta,
  parseNumber,
  parsePoint,
  parsePointDistance,
  parseRect,
  usage,
} from "./parse.js";

// ---------------------------------------------------------------------------
// types

export type OptionValue = string | boolean | string[] | undefined;

export interface OptionSpec {
  readonly type: "string" | "boolean";
  readonly short?: string;
  readonly multiple?: boolean;
  readonly description: string;
}

export interface CommandContext {
  readonly name: string;
  readonly args: readonly string[];
  readonly opts: Readonly<Record<string, OptionValue>>;
  readonly cwd: string;
  readonly dryRun: boolean;
  readonly yes: boolean;
  readonly logger: Logger;
  readonly clock: () => Date;
  readonly stdin?: () => Promise<string>;
  /** Opens the project (from --project or upward from cwd). */
  project(options?: { readOnly?: boolean }): Promise<ProjectDirectory>;
}

export interface Outcome {
  readonly result?: unknown;
  /** Human-readable output (one entry per line). */
  readonly lines?: readonly string[];
  readonly changes?: readonly Change[];
  readonly diagnostics?: readonly Diagnostic[];
  /** Default 0. */
  readonly exit?: number;
}

export interface Command {
  readonly name: string;
  readonly summary: string;
  readonly usage: string;
  readonly args: readonly [min: number, max: number];
  readonly options: Readonly<Record<string, OptionSpec>>;
  run(ctx: CommandContext): Promise<Outcome>;
}

// ---------------------------------------------------------------------------
// helpers

const str = (ctx: CommandContext, key: string): string | undefined => ctx.opts[key] as string | undefined;
const flag = (ctx: CommandContext, key: string): boolean => ctx.opts[key] === true;
const many = (ctx: CommandContext, key: string): string[] => (ctx.opts[key] as string[] | undefined) ?? [];
const defined = <T extends Record<string, unknown>>(o: T): { [K in keyof T]?: Exclude<T[K], undefined> } =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };
const required = (ctx: CommandContext, key: string): string => {
  const v = str(ctx, key);
  if (v === undefined) throw usage(`'${ctx.name}' needs --${key}`);
  return v;
};

/** Runs operations against the project and turns a failed result into an error. */
async function applyOps(ctx: CommandContext, ops: readonly Operation[], result?: unknown): Promise<Outcome> {
  const project = await ctx.project();
  const r = await project.apply(ops, { dryRun: ctx.dryRun, tool: `cli:${ctx.name}` });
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
  const verb = ctx.dryRun ? "would change" : "changed";
  const lines = [
    ...r.changes.map((c) => `${c.action.padEnd(6)} ${c.kind} ${c.map ? `${c.map}/` : ""}${c.id}`),
    `${verb} ${r.changes.length} item(s); revision ${r.revision}${ctx.dryRun ? " (dry run, nothing written)" : ""}`,
  ];
  return {
    result: {
      revision: r.revision,
      previousRevision: r.previousRevision,
      dryRun: r.dryRun,
      files: r.files,
      ...(result ?? {}),
    },
    lines,
    changes: r.changes,
    diagnostics: r.diagnostics.filter((d) => d.severity !== "info"),
  };
}

async function geometryArg(ctx: CommandContext): Promise<Geometry | undefined> {
  const at = str(ctx, "at");
  const geometry = str(ctx, "geometry");
  if (at !== undefined && geometry !== undefined) throw usage("use either --at or --geometry");
  if (at !== undefined) return { type: "Point", coordinates: parsePoint(at, "--at") };
  if (geometry !== undefined) return (await parseJsonArg(geometry, "--geometry", ctx.cwd, ctx.stdin)) as Geometry;
  return undefined;
}

/** A ring (list of points) or a list of rings; rings are closed if needed. */
async function polygonArg(ctx: CommandContext, text: string): Promise<PolygonGeometry> {
  const value = await parseJsonArg(text, "--polygon", ctx.cwd, ctx.stdin);
  if (value && typeof value === "object" && (value as { type?: unknown }).type === "Polygon")
    return value as PolygonGeometry;
  if (!Array.isArray(value) || value.length === 0)
    throw usage("--polygon expects a ring [[x,y],…] or rings [[[x,y],…],…]");
  const rings = (Array.isArray(value[0]?.[0]) ? value : [value]) as Vec2[][];
  const closed = rings.map((ring) => {
    const first = ring[0];
    const last = ring[ring.length - 1];
    return first && last && (first[0] !== last[0] || first[1] !== last[1]) ? [...ring, first] : ring;
  });
  return { type: "Polygon", coordinates: closed };
}

function formatObject(o: MapObject): string {
  const g = o.geometry;
  const where = g.type === "Point" ? g.coordinates.join(",") : `${g.type}`;
  return `${o.id.padEnd(24)} ${o.type.padEnd(14)} ${where.padEnd(14)} ${o.name}`;
}

// ---------------------------------------------------------------------------
// commands

const constraintOptions: Record<string, OptionSpec> = {
  bounds: { type: "string", description: "x,y,w,h: sampling rectangle" },
  "in-region": { type: "string", multiple: true, description: "region id (repeatable)" },
  "in-area": { type: "string", multiple: true, description: "area id (repeatable)" },
  "in-area-type": { type: "string", multiple: true, description: "area type (repeatable)" },
  "not-in-area": { type: "string", multiple: true, description: "area id to avoid (repeatable)" },
  "not-in-area-type": { type: "string", multiple: true, description: "area type to avoid (repeatable)" },
  "min-distance-objects": { type: "string", description: "d or d:type,type: distance to existing objects" },
  "min-distance": { type: "string", multiple: true, description: "x,y:d (repeatable)" },
  "max-distance": { type: "string", multiple: true, description: "x,y:d (repeatable)" },
};

function constraintsOf(ctx: CommandContext): PlacementConstraints {
  const c: Record<string, unknown> = {};
  const bounds = str(ctx, "bounds");
  if (bounds !== undefined) c.bounds = parseRect(bounds, "--bounds");
  const lists: [string, string][] = [
    ["in-region", "regions"],
    ["in-area", "inAreas"],
    ["in-area-type", "inAreaTypes"],
    ["not-in-area", "notInAreas"],
    ["not-in-area-type", "notInAreaTypes"],
  ];
  for (const [opt, key] of lists) {
    const v = many(ctx, opt).flatMap((x) => parseList(x) ?? []);
    if (v.length) c[key] = v;
  }
  const mdo = str(ctx, "min-distance-objects");
  if (mdo !== undefined) {
    const [d, types] = mdo.split(":");
    c.minDistanceToObjects = {
      distance: parseNumber(d ?? "", "--min-distance-objects", { min: 0 }),
      ...(types ? { types: parseList(types) } : {}),
    };
  }
  const min = many(ctx, "min-distance").map((x) => parsePointDistance(x, "--min-distance"));
  if (min.length) c.minDistanceTo = min;
  const max = many(ctx, "max-distance").map((x) => parsePointDistance(x, "--max-distance"));
  if (max.length) c.maxDistanceTo = max;
  return c as PlacementConstraints;
}

const objectFields: Record<string, OptionSpec> = {
  name: { type: "string", description: "display name" },
  at: { type: "string", description: "x,y: point geometry" },
  geometry: { type: "string", description: "geometry as JSON, file or -" },
  layer: { type: "string", description: "layer id" },
  region: { type: "string", description: "region id" },
  label: { type: "string", description: "label text" },
  state: { type: "string", description: "state name" },
  style: { type: "string", description: "style id" },
  meta: { type: "string", multiple: true, description: "key=value metadata (repeatable)" },
};

async function regionFields(ctx: CommandContext, project: ProjectDirectory, mapId: string, existing?: Region) {
  const map = mapOf(project, mapId);
  const set: Record<string, unknown> = {};
  const name = str(ctx, "name");
  if (name !== undefined) set.name = name;
  const boundsText = str(ctx, "bounds");
  const bounds = boundsText !== undefined ? parseRect(boundsText, "--bounds") : (existing?.bounds ?? map.bounds);
  if (boundsText !== undefined) set.bounds = bounds;
  const image = str(ctx, "image");
  const placementKind = str(ctx, "placement");
  if (image !== undefined || placementKind !== undefined) {
    const asset = image ?? existing?.background?.asset;
    if (!asset) throw usage("--placement needs --image (or an existing background)");
    let width = existing?.background?.width;
    let height = existing?.background?.height;
    const sizeText = str(ctx, "image-size");
    if (sizeText !== undefined) {
      [width, height] = parsePoint(sizeText, "--image-size");
    } else if (image !== undefined) {
      ({ width, height } = await assetSize(project, asset));
    }
    if (!(width && height)) throw usage(`Cannot read the size of '${asset}'; pass --image-size w,h`);
    let placement: Placement;
    switch (placementKind ?? "rect") {
      case "rect":
        placement = { type: "rect", bounds };
        break;
      case "affine": {
        const m = (str(ctx, "matrix") ?? "").split(",").map(Number);
        if (m.length !== 6 || m.some((v) => !Number.isFinite(v)))
          throw usage("--placement affine needs --matrix a,b,c,d,e,f");
        placement = { type: "affine", matrix: m };
        break;
      }
      case "points": {
        const points = str(ctx, "points");
        if (points === undefined) throw usage("--placement points needs --points <json|file>");
        placement = {
          type: "controlPoints",
          points: (await parseJsonArg(points, "--points", ctx.cwd, ctx.stdin)) as { image: Vec2; world: Vec2 }[],
        };
        break;
      }
      default:
        throw usage("--placement expects rect, affine or points");
    }
    set.background = { ...existing?.background, asset, width, height, placement };
  }
  return { set, bounds };
}

const regionOptions: Record<string, OptionSpec> = {
  name: { type: "string", description: "display name (default: id)" },
  bounds: { type: "string", description: "x,y,w,h (default: map bounds)" },
  image: { type: "string", description: "background asset (project-relative)" },
  "image-size": { type: "string", description: "w,h in pixels, if it cannot be read from the file" },
  placement: { type: "string", description: "rect (default), affine or points" },
  matrix: { type: "string", description: "a,b,c,d,e,f for --placement affine" },
  points: { type: "string", description: "control points JSON for --placement points" },
};

/** Section options shared by preview and control-image. */
function parseView(ctx: CommandContext): FitTarget {
  const views = ["region", "bbox", "objects"].filter((k) => str(ctx, k) !== undefined);
  if (views.length > 1) throw usage("use only one of --region, --bbox, --objects");
  return str(ctx, "region") !== undefined
    ? { region: str(ctx, "region")! }
    : str(ctx, "bbox") !== undefined
      ? parseRect(str(ctx, "bbox")!, "--bbox")
      : str(ctx, "objects") !== undefined
        ? { objects: parseList(str(ctx, "objects"))! }
        : "map";
}

/** Writes an image to a user-chosen file (overwrite needs --yes, nothing written with --dry-run). */
async function writeOut(ctx: CommandContext, out: string, data: string | Uint8Array): Promise<string> {
  const file = resolve(ctx.cwd, out);
  if ((await hashFile(file)) !== null && !ctx.yes) {
    throw new AtlasError("ATLAS_WRITE_WOULD_OVERWRITE", `'${out}' already exists`, {
      details: { file: out },
      hint: "Pass --yes to replace it.",
    });
  }
  if (!ctx.dryRun) {
    await mkdir(dirname(file), { recursive: true });
    await writeFileAtomic(file, data);
  }
  return file;
}

export const COMMANDS: readonly Command[] = [
  {
    name: "project init",
    summary: "create a project in a directory (empty or the neutral example)",
    usage: "atlas project init <dir> [--name n] [--id id] [--template empty|neutral]",
    args: [1, 1],
    options: {
      name: { type: "string", description: "project name (default: directory name)" },
      id: { type: "string", description: "project id (default: from the directory name)" },
      template: { type: "string", description: "empty (default) or neutral" },
    },
    async run(ctx) {
      const dir = resolve(ctx.cwd, ctx.args[0]!);
      const template = str(ctx, "template") ?? "empty";
      if (template !== "empty" && template !== "neutral") throw usage("--template expects empty or neutral");
      if (ctx.dryRun)
        return { result: { root: dir, template, dryRun: true }, lines: [`would create a project in ${dir}`] };
      const r = await initProject(dir, {
        template,
        ...(str(ctx, "id") !== undefined ? { id: str(ctx, "id")! } : {}),
        ...(str(ctx, "name") !== undefined ? { name: str(ctx, "name")! } : {}),
        clock: ctx.clock,
        tool: "cli:project init",
      });
      return { result: r, lines: [`created ${r.files.length} file(s) in ${r.root}`] };
    },
  },
  {
    name: "project inspect",
    summary: "overview: maps, regions, types, counts, revision, diagnostics",
    usage: "atlas project inspect",
    args: [0, 0],
    options: {},
    async run(ctx) {
      const p = await ctx.project({ readOnly: true });
      const result = inspectProject(p);
      return {
        result,
        lines: [
          `${result.name} (${result.id}) · revision ${result.revision}`,
          ...result.maps.map(
            (m) => `  map ${m.id}: ${m.objects} objects, ${m.areas} areas, regions ${m.regions.join(", ") || "-"}`,
          ),
          `  object types: ${result.objectTypes.join(", ") || "-"}`,
          `  area types: ${result.areaTypes.join(", ") || "-"}`,
          `  diagnostics: ${result.diagnostics.errors} errors, ${result.diagnostics.warnings} warnings`,
        ],
      };
    },
  },
  {
    name: "map list",
    summary: "list maps",
    usage: "atlas map list",
    args: [0, 0],
    options: {},
    async run(ctx) {
      const maps = (await ctx.project({ readOnly: true })).state().maps;
      const result = maps.map((m) => ({ id: m.id, name: m.name, bounds: m.bounds }));
      return {
        result,
        lines: result.map(
          (m) =>
            `${m.id.padEnd(24)} ${[m.bounds.x, m.bounds.y, m.bounds.width, m.bounds.height].join(",").padEnd(18)} ${m.name}`,
        ),
      };
    },
  },
  {
    name: "map create",
    summary: "create a map",
    usage: "atlas map create <id> --name n [--bounds x,y,w,h] [--description d]",
    args: [1, 1],
    options: {
      name: { type: "string", description: "display name" },
      bounds: { type: "string", description: "x,y,w,h (default 0,0,1000,1000)" },
      description: { type: "string", description: "description" },
    },
    run: (ctx) =>
      applyOps(ctx, [
        {
          op: "map.create",
          value: {
            id: ctx.args[0]!,
            name: required(ctx, "name"),
            bounds: parseRect(str(ctx, "bounds") ?? "0,0,1000,1000", "--bounds"),
            ...(str(ctx, "description") !== undefined ? { description: str(ctx, "description")! } : {}),
          },
        },
      ]),
  },
  {
    name: "map update",
    summary: "change name, bounds or description of a map",
    usage: "atlas map update <id> [--name n] [--bounds x,y,w,h] [--description d]",
    args: [1, 1],
    options: {
      name: { type: "string", description: "display name" },
      bounds: { type: "string", description: "x,y,w,h" },
      description: { type: "string", description: "description ('' removes it)" },
    },
    run(ctx) {
      const set: Record<string, unknown> = {};
      if (str(ctx, "name") !== undefined) set.name = str(ctx, "name");
      if (str(ctx, "bounds") !== undefined) set.bounds = parseRect(str(ctx, "bounds")!, "--bounds");
      const d = str(ctx, "description");
      if (d !== undefined) set.description = d === "" ? null : d;
      if (!Object.keys(set).length) throw usage("map update needs --name, --bounds or --description");
      return applyOps(ctx, [{ op: "map.update", map: ctx.args[0]!, set } as Operation]);
    },
  },
  {
    name: "map delete",
    summary: "remove a map and its file",
    usage: "atlas map delete <id>",
    args: [1, 1],
    options: {},
    run: (ctx) => applyOps(ctx, [{ op: "map.remove", map: ctx.args[0]! }]),
  },
  {
    name: "region create",
    summary: "create a region, optionally with a background image",
    usage:
      "atlas region create <map> <id> [--name n] [--bounds x,y,w,h] [--image asset] [--placement rect|affine|points]",
    args: [2, 2],
    options: regionOptions,
    async run(ctx) {
      const [mapId, id] = ctx.args as [string, string];
      const { set, bounds } = await regionFields(ctx, await ctx.project(), mapId);
      const value = {
        id,
        name: (set.name as string | undefined) ?? id,
        bounds,
        ...(set.background ? { background: set.background } : {}),
      };
      return applyOps(ctx, [{ op: "region.create", map: mapId, value } as Operation]);
    },
  },
  {
    name: "region update",
    summary: "change a region or its background image",
    usage: "atlas region update <map> <id> [--name n] [--bounds x,y,w,h] [--image asset] [--placement …]",
    args: [2, 2],
    options: regionOptions,
    async run(ctx) {
      const [mapId, id] = ctx.args as [string, string];
      const project = await ctx.project();
      const existing = mapOf(project, mapId).regions.find((r) => r.id === id);
      if (!existing)
        throw new AtlasError("ATLAS_REF_UNKNOWN", `Unknown region '${id}' on map '${mapId}'`, {
          details: { map: mapId, id },
        });
      const { set } = await regionFields(ctx, project, mapId, existing);
      if (!Object.keys(set).length) throw usage("region update needs at least one change");
      return applyOps(ctx, [{ op: "region.update", map: mapId, id, set } as Operation]);
    },
  },
  {
    name: "region delete",
    summary: "remove a region",
    usage: "atlas region delete <map> <id>",
    args: [2, 2],
    options: {},
    run: (ctx) => applyOps(ctx, [{ op: "region.remove", map: ctx.args[0]!, id: ctx.args[1]! }]),
  },
  {
    name: "asset add",
    summary: "copy an image into the project (reads its size)",
    usage: "atlas asset add <file> [--as assets/…] [--yes]",
    args: [1, 1],
    options: { as: { type: "string", description: "target path under assets/" } },
    async run(ctx) {
      const project = await ctx.project();
      const from = resolve(ctx.cwd, ctx.args[0]!);
      const a = await project.importAsset({
        from,
        allowExternal: true,
        ...(str(ctx, "as") !== undefined ? { to: str(ctx, "as")! } : {}),
        overwrite: ctx.yes,
        dryRun: ctx.dryRun,
        tool: "cli:asset add",
      });
      const size = a.width !== undefined ? ` ${a.width}×${a.height}` : "";
      return {
        result: a,
        lines: [
          `${a.copied ? "added" : ctx.dryRun ? "would add" : "unchanged"} ${a.path} (${a.format}${size}, ${a.bytes} bytes)`,
          ...a.warnings.map((w) => `warning: ${w}`),
        ],
      };
    },
  },
  {
    name: "object create",
    summary: "create a static object",
    usage:
      "atlas object create <map> --type t --name n (--at x,y | --geometry json) [--id id] [--layer l] [--meta k=v]",
    args: [1, 1],
    options: {
      ...objectFields,
      type: { type: "string", description: "object type" },
      id: { type: "string", description: "id (default: <type>-<n>)" },
    },
    async run(ctx) {
      const mapId = ctx.args[0]!;
      const type = required(ctx, "type");
      const geometry = await geometryArg(ctx);
      if (!geometry) throw usage("object create needs --at or --geometry");
      const project = await ctx.project();
      const id = str(ctx, "id") ?? uniqueId(project, mapId, type);
      const value: Record<string, unknown> = { id, type, name: required(ctx, "name"), geometry };
      for (const k of ["layer", "region", "label", "state", "style"])
        if (str(ctx, k) !== undefined) value[k] = str(ctx, k);
      if (many(ctx, "meta").length) value.metadata = parseMeta(many(ctx, "meta"));
      return applyOps(ctx, [{ op: "object.create", map: mapId, value } as unknown as Operation], { id });
    },
  },
  {
    name: "object update",
    summary: "change a static object",
    usage: "atlas object update <map> <id> [--name n] [--at x,y] [--visible true|false] [--interactive true|false] …",
    args: [2, 2],
    options: {
      ...objectFields,
      type: { type: "string", description: "object type" },
      visible: { type: "string", description: "true or false" },
      interactive: { type: "string", description: "true or false" },
    },
    async run(ctx) {
      const set: Record<string, unknown> = {};
      const geometry = await geometryArg(ctx);
      if (geometry) set.geometry = geometry;
      for (const k of ["name", "type", "layer", "region", "label", "state", "style"]) {
        const v = str(ctx, k);
        if (v !== undefined) set[k] = v === "" && k !== "name" && k !== "type" ? null : v;
      }
      for (const k of ["visible", "interactive"])
        if (str(ctx, k) !== undefined) set[k] = parseBool(str(ctx, k)!, `--${k}`);
      if (many(ctx, "meta").length) {
        const current = mapOf(await ctx.project(), ctx.args[0]!).objects.find((o) => o.id === ctx.args[1]);
        set.metadata = { ...current?.metadata, ...parseMeta(many(ctx, "meta")) };
      }
      if (!Object.keys(set).length) throw usage("object update needs at least one change");
      return applyOps(ctx, [{ op: "object.update", map: ctx.args[0]!, id: ctx.args[1]!, set } as Operation]);
    },
  },
  {
    name: "object delete",
    summary: "remove static objects",
    usage: "atlas object delete <map> <id>…",
    args: [2, Infinity],
    options: {},
    run: (ctx) =>
      applyOps(
        ctx,
        ctx.args.slice(1).map((id) => ({ op: "object.remove", map: ctx.args[0]!, id }) as Operation),
      ),
  },
  {
    name: "object query",
    summary: "find objects",
    usage:
      "atlas object query <map> [--type t,…] [--layer l,…] [--region r,…] [--near x,y --radius r] [--in-area a] [--in-area-type t] [--bbox x,y,w,h] [--text s] [--contains] [--limit n]",
    args: [1, 1],
    options: {
      type: { type: "string", description: "types (comma-separated)" },
      layer: { type: "string", description: "layers (comma-separated)" },
      region: { type: "string", description: "regions (comma-separated)" },
      near: { type: "string", description: "x,y: circle centre (with --radius), sorted by distance" },
      radius: { type: "string", description: "circle radius" },
      "in-area": { type: "string", description: "area id" },
      "in-area-type": { type: "string", description: "area type" },
      bbox: { type: "string", description: "x,y,w,h" },
      text: { type: "string", description: "substring of name or id" },
      visible: { type: "string", description: "true or false" },
      contains: { type: "boolean", description: "completely inside instead of intersecting" },
      limit: { type: "string", description: "maximum number of results" },
    },
    async run(ctx) {
      const atlas = atlasFor(await ctx.project({ readOnly: true }));
      const q: Record<string, unknown> = {};
      const types = parseList(str(ctx, "type"));
      if (types) q.types = types;
      const layers = parseList(str(ctx, "layer"));
      if (layers) q.layers = layers;
      const regions = parseList(str(ctx, "region"));
      if (regions) q.regions = regions;
      if (str(ctx, "text") !== undefined) q.text = str(ctx, "text");
      if (str(ctx, "visible") !== undefined) q.visible = parseBool(str(ctx, "visible")!, "--visible");
      if (str(ctx, "limit") !== undefined)
        q.limit = parseNumber(str(ctx, "limit")!, "--limit", { integer: true, min: 0 });
      const within: unknown[] = [];
      if (str(ctx, "near") !== undefined) {
        const radius = str(ctx, "radius");
        if (radius === undefined) throw usage("--near needs --radius");
        within.push({
          circle: {
            center: parsePoint(str(ctx, "near")!, "--near"),
            radius: parseNumber(radius, "--radius", { min: 0 }),
          },
        });
        q.sort = "distance";
      } else if (str(ctx, "radius") !== undefined) throw usage("--radius needs --near");
      if (str(ctx, "in-area") !== undefined) within.push({ area: str(ctx, "in-area") });
      if (str(ctx, "in-area-type") !== undefined) within.push({ areaType: str(ctx, "in-area-type") });
      if (str(ctx, "bbox") !== undefined) within.push({ bbox: parseRect(str(ctx, "bbox")!, "--bbox") });
      if (within.length > 1) throw usage("use only one of --near, --in-area, --in-area-type, --bbox");
      if (within.length) q.within = within[0];
      if (flag(ctx, "contains")) q.mode = "contains";
      const objects = atlas.map(ctx.args[0]!).objects.query(q as ObjectQuery);
      return { result: objects, lines: [...objects.map(formatObject), `${objects.length} object(s)`] };
    },
  },
  {
    name: "area create",
    summary: "create an area",
    usage: "atlas area create <map> --type t --name n --polygon <json|file|-> [--id id]",
    args: [1, 1],
    options: {
      type: { type: "string", description: "area type" },
      name: { type: "string", description: "display name" },
      polygon: { type: "string", description: "ring [[x,y],…] or rings, as JSON, file or -" },
      id: { type: "string", description: "id (default: <type>-<n>)" },
      style: { type: "string", description: "style id" },
    },
    async run(ctx) {
      const mapId = ctx.args[0]!;
      const type = required(ctx, "type");
      const geometry = await polygonArg(ctx, required(ctx, "polygon"));
      const id = str(ctx, "id") ?? uniqueId(await ctx.project(), mapId, type);
      const value: Record<string, unknown> = { id, type, name: required(ctx, "name"), geometry };
      if (str(ctx, "style") !== undefined) value.style = str(ctx, "style");
      return applyOps(ctx, [{ op: "area.create", map: mapId, value: value as unknown as Area }], { id });
    },
  },
  {
    name: "area update",
    summary: "change an area",
    usage: "atlas area update <map> <id> [--name n] [--type t] [--polygon json] [--visible true|false]",
    args: [2, 2],
    options: {
      type: { type: "string", description: "area type" },
      name: { type: "string", description: "display name" },
      polygon: { type: "string", description: "ring or rings as JSON, file or -" },
      visible: { type: "string", description: "true or false" },
      style: { type: "string", description: "style id ('' removes it)" },
    },
    async run(ctx) {
      const set: Record<string, unknown> = {};
      if (str(ctx, "name") !== undefined) set.name = str(ctx, "name");
      if (str(ctx, "type") !== undefined) set.type = str(ctx, "type");
      if (str(ctx, "polygon") !== undefined) set.geometry = await polygonArg(ctx, str(ctx, "polygon")!);
      if (str(ctx, "visible") !== undefined) set.visible = parseBool(str(ctx, "visible")!, "--visible");
      if (str(ctx, "style") !== undefined) set.style = str(ctx, "style") === "" ? null : str(ctx, "style");
      if (!Object.keys(set).length) throw usage("area update needs at least one change");
      return applyOps(ctx, [{ op: "area.update", map: ctx.args[0]!, id: ctx.args[1]!, set } as Operation]);
    },
  },
  {
    name: "area delete",
    summary: "remove areas",
    usage: "atlas area delete <map> <id>…",
    args: [2, Infinity],
    options: {},
    run: (ctx) =>
      applyOps(
        ctx,
        ctx.args.slice(1).map((id) => ({ op: "area.remove", map: ctx.args[0]!, id }) as Operation),
      ),
  },
  {
    name: "apply",
    summary: "apply an operations batch atomically ({ operations: [...] } or a list)",
    usage: "atlas apply <ops.json|->",
    args: [1, 1],
    options: {},
    async run(ctx) {
      const value = await parseJsonArg(ctx.args[0]!, "operations", ctx.cwd, ctx.stdin);
      const batch = Array.isArray(value) ? { operations: value } : value;
      const diagnostics = validateOperationBatch(batch);
      if (diagnostics.length) {
        throw new AtlasError(
          "ATLAS_SCHEMA_INVALID",
          `Invalid operations: ${diagnostics[0]!.message} at ${diagnostics[0]!.path}`,
          {
            details: { diagnostics: diagnostics.slice(0, 20) },
            hint: "See schemas/operations.schema.json.",
          },
        );
      }
      return applyOps(ctx, (batch as { operations: Operation[] }).operations);
    },
  },
  {
    name: "coords",
    summary: "convert points between world, image (u,v) and image pixel coordinates",
    usage: "atlas coords <map> --from world|image|pixel --to world|image|pixel --region r <x,y>…",
    args: [2, Infinity],
    options: {
      from: { type: "string", description: "world, image or pixel" },
      to: { type: "string", description: "world, image or pixel" },
      region: { type: "string", description: "region with a background image" },
    },
    async run(ctx) {
      const kinds = ["world", "image", "pixel"];
      const from = required(ctx, "from");
      const to = required(ctx, "to");
      if (!kinds.includes(from) || !kinds.includes(to)) throw usage("--from and --to expect world, image or pixel");
      const region = required(ctx, "region");
      const c = atlasFor(await ctx.project({ readOnly: true })).map(ctx.args[0]!).coords;
      const toWorld = (p: Vec2): Vec2 =>
        from === "world" ? p : from === "image" ? c.imageToWorld(region, p) : c.pixelToWorld(region, p);
      const fromWorld = (p: Vec2): Vec2 =>
        to === "world" ? p : to === "image" ? c.worldToImage(region, p) : c.worldToPixel(region, p);
      const result = ctx.args.slice(1).map((text) => {
        const input = parsePoint(text);
        return { input, output: fromWorld(toWorld(input)) };
      });
      return {
        result,
        lines: result.map((r) => `${r.input.join(",")} → ${r.output.map((v) => Math.round(v * 1e6) / 1e6).join(",")}`),
      };
    },
  },
  {
    name: "position validate",
    summary: "check a position against placement constraints",
    usage: "atlas position validate <map> <x,y> [constraints]",
    args: [2, 2],
    options: constraintOptions,
    async run(ctx) {
      const atlas = atlasFor(await ctx.project({ readOnly: true }));
      const r = atlas.map(ctx.args[0]!).positions.validate(parsePoint(ctx.args[1]!), constraintsOf(ctx));
      return {
        result: r,
        lines: [
          ...r.checks.map(
            (c) =>
              `${c.ok ? "ok  " : "FAIL"} ${c.constraint}${c.detail !== undefined ? ` ${JSON.stringify(c.detail)}` : ""}`,
          ),
          r.valid ? "valid" : "invalid",
        ],
        exit: r.valid ? 0 : 3,
      };
    },
  },
  {
    name: "position random",
    summary: "random valid position(s), deterministic per seed",
    usage: "atlas position random <map> [--seed s] [--count n] [--max-attempts n] [--min-spacing d] [constraints]",
    args: [1, 1],
    options: {
      ...constraintOptions,
      seed: { type: "string", description: "seed (number or text, default 0)" },
      count: { type: "string", description: "number of positions (default 1)" },
      "max-attempts": { type: "string", description: "candidates per position (default 1000)" },
      "min-spacing": { type: "string", description: "distance between the new positions" },
    },
    async run(ctx) {
      const atlas = atlasFor(await ctx.project({ readOnly: true }));
      const seedText = str(ctx, "seed") ?? "0";
      const seed = /^-?\d+$/.test(seedText) && Number.isSafeInteger(Number(seedText)) ? Number(seedText) : seedText;
      const count = parseNumber(str(ctx, "count") ?? "1", "--count", { integer: true, min: 1 });
      const options = {
        random: createSeededRandom(seed),
        ...(str(ctx, "max-attempts") !== undefined
          ? { maxAttempts: parseNumber(str(ctx, "max-attempts")!, "--max-attempts", { integer: true, min: 1 }) }
          : {}),
        ...(str(ctx, "min-spacing") !== undefined
          ? { minSpacing: parseNumber(str(ctx, "min-spacing")!, "--min-spacing", { min: 0 }) }
          : {}),
      };
      const results = atlas.map(ctx.args[0]!).positions.randomMany(count, constraintsOf(ctx), options);
      const failed = results.find((r) => !r.ok);
      return {
        result: { seed, results },
        lines: results.map((r) =>
          r.ok
            ? `${r.position.map((v) => Math.round(v * 1000) / 1000).join(",")}  (${r.attempts} attempts)`
            : `exhausted after ${r.attempts} attempts: ${JSON.stringify(r.rejectedBy)}`,
        ),
        exit: failed ? 3 : 0,
      };
    },
  },
  {
    name: "validate",
    summary: "full validation report",
    usage: "atlas validate [--strict]",
    args: [0, 0],
    options: { strict: { type: "boolean", description: "warnings also fail (exit 1)" } },
    async run(ctx) {
      const p = await ctx.project({ readOnly: true });
      const diagnostics = p.diagnostics();
      const errors = diagnostics.filter((d) => d.severity === "error").length;
      const warnings = diagnostics.filter((d) => d.severity === "warning").length;
      const fail = errors > 0 || (flag(ctx, "strict") && warnings > 0);
      return {
        result: { valid: !fail, errors, warnings, revision: p.revision() },
        diagnostics,
        lines: [`${errors} error(s), ${warnings} warning(s)`],
        exit: fail ? 1 : 0,
      };
    },
  },
  {
    name: "preview",
    summary: "render a PNG or SVG preview",
    usage:
      "atlas preview <map> [-o out.png] [--region r | --bbox x,y,w,h | --objects a,b] [--width n] [--height n] [--layers a,b] [--grid] [--grid-step n] [--ids] [--areas] [--diagnostics] [--state file] [--format png|svg] [--renderer resvg|browser]",
    args: [1, 1],
    options: {
      out: { type: "string", short: "o", description: "output file (default: .atlas/previews/)" },
      region: { type: "string", description: "fit a region" },
      bbox: { type: "string", description: "fit a world rectangle x,y,w,h" },
      objects: { type: "string", description: "fit objects (comma-separated ids)" },
      width: { type: "string", description: "width in pixels" },
      height: { type: "string", description: "height in pixels" },
      layers: { type: "string", description: "layers to show (comma-separated)" },
      grid: { type: "boolean", description: "coordinate grid with automatic step" },
      "grid-step": { type: "string", description: "coordinate grid with a fixed step" },
      ids: { type: "boolean", description: "show ids" },
      areas: { type: "boolean", description: "show areas" },
      diagnostics: { type: "boolean", description: "mark validation findings" },
      state: { type: "string", description: "runtime state file to show" },
      format: { type: "string", description: "png (default) or svg" },
      renderer: { type: "string", description: "resvg (default) or browser" },
    },
    async run(ctx) {
      const project = await ctx.project({ readOnly: true });
      const view = parseView(ctx);
      const out = str(ctx, "out");
      const format = (str(ctx, "format") ?? (out?.toLowerCase().endsWith(".svg") ? "svg" : "png")) as "png" | "svg";
      let runtimeState: RuntimeState | undefined;
      if (str(ctx, "state") !== undefined) {
        const read = readDocument(
          "runtimeState",
          await parseJsonArg(str(ctx, "state")!, "--state", ctx.cwd, ctx.stdin),
        );
        if (!read.ok)
          throw new AtlasError("ATLAS_SCHEMA_INVALID", `--state: ${read.diagnostics[0]!.message}`, {
            details: { diagnostics: read.diagnostics },
          });
        runtimeState = read.value;
      }
      const options = {
        map: ctx.args[0]!,
        view,
        format,
        ...(str(ctx, "width") !== undefined
          ? { width: parseNumber(str(ctx, "width")!, "--width", { integer: true, min: 1 }) }
          : {}),
        ...(str(ctx, "height") !== undefined
          ? { height: parseNumber(str(ctx, "height")!, "--height", { integer: true, min: 1 }) }
          : {}),
        ...(str(ctx, "layers") !== undefined ? { layers: parseList(str(ctx, "layers"))! } : {}),
        ...(str(ctx, "grid-step") !== undefined
          ? { grid: parseNumber(str(ctx, "grid-step")!, "--grid-step", { min: 0 }) }
          : flag(ctx, "grid")
            ? { grid: true }
            : {}),
        ids: flag(ctx, "ids"),
        areas: flag(ctx, "areas"),
        diagnostics: flag(ctx, "diagnostics") ? project.diagnostics() : false,
        ...(runtimeState ? { runtimeState } : {}),
        ...(str(ctx, "renderer") !== undefined ? { renderer: str(ctx, "renderer") as "resvg" | "browser" } : {}),
      };
      let file: string;
      let r;
      if (out === undefined) {
        r = await previewProject(project, options);
        file = resolve(project.root, r.file!);
      } else {
        r = await previewProject(project, { ...options, save: false });
        file = await writeOut(ctx, out, r.png ?? r.svg);
      }
      const { svg: _svg, png: _png, ...meta } = r;
      void _svg;
      void _png;
      return {
        result: { ...meta, file },
        lines: [
          `${ctx.dryRun && out !== undefined ? "would write" : "wrote"} ${file} (${r.width}×${r.height})`,
          ...r.warnings.map((w) => `warning: ${w}`),
        ],
      };
    },
  },
  {
    name: "control-image",
    summary: "export a control image (mask, lines or segments) without labels and markers",
    usage:
      "atlas control-image <map> [-o out.png] [--kind mask|lines|segments] [--region r | --bbox x,y,w,h | --objects a,b] [--width n] [--height n] [--fit contain|cover|stretch] [--area-types a,b] [--object-types a,b] [--line-width n] [--invert] [--antialias|--no-antialias] [--colors type=#rrggbb,…] [--background #rrggbb] [--format png|svg]",
    args: [1, 1],
    options: {
      out: { type: "string", short: "o", description: "output file (default: .atlas/previews/)" },
      kind: { type: "string", description: "mask (default), lines or segments" },
      region: { type: "string", description: "section: a region" },
      bbox: { type: "string", description: "section: a world rectangle x,y,w,h" },
      objects: { type: "string", description: "section: objects (comma-separated ids)" },
      width: { type: "string", description: "width in pixels (1 to 8192)" },
      height: { type: "string", description: "height in pixels (1 to 8192)" },
      fit: { type: "string", description: "with width and height: contain (default), cover or stretch" },
      "area-types": { type: "string", description: "area types to draw (default: all on the map)" },
      "object-types": { type: "string", description: "object types to draw (polygons and lines)" },
      "line-width": { type: "string", description: "line width in pixels (default 2)" },
      invert: { type: "boolean", description: "black on white" },
      antialias: { type: "boolean", description: "smooth edges (default only for lines)" },
      "no-antialias": { type: "boolean", description: "exact colours, no smoothing" },
      colors: { type: "string", description: "segments: type=#rrggbb, comma-separated" },
      background: { type: "string", description: "segments: background colour #rrggbb" },
      format: { type: "string", description: "png (default) or svg" },
    },
    async run(ctx) {
      const project = await ctx.project({ readOnly: true });
      const out = str(ctx, "out");
      if (flag(ctx, "antialias") && flag(ctx, "no-antialias"))
        throw usage("use only one of --antialias, --no-antialias");
      const kind = str(ctx, "kind");
      if (kind !== undefined && !CONTROL_KINDS.includes(kind as ControlKind))
        throw usage(`--kind must be one of: ${CONTROL_KINDS.join(", ")}`);
      const fit = str(ctx, "fit");
      if (fit !== undefined && !CONTROL_FITS.includes(fit as ControlFit))
        throw usage(`--fit must be one of: ${CONTROL_FITS.join(", ")}`);
      let colors: Record<string, string> | undefined;
      if (str(ctx, "colors") !== undefined) {
        colors = {};
        for (const pair of parseList(str(ctx, "colors"))!) {
          const m = /^([^=]+)=(.+)$/.exec(pair);
          if (!m) throw usage(`--colors expects type=#rrggbb, got '${pair}'`);
          colors[m[1]!] = m[2]!;
        }
      }
      const int = (name: string) =>
        str(ctx, name) !== undefined ? parseNumber(str(ctx, name)!, `--${name}`, { integer: true, min: 1 }) : undefined;
      const format = (str(ctx, "format") ?? (out?.toLowerCase().endsWith(".svg") ? "svg" : "png")) as "png" | "svg";
      const options = {
        map: ctx.args[0]!,
        view: parseView(ctx),
        format,
        ...defined({
          kind: kind as ControlKind | undefined,
          width: int("width"),
          height: int("height"),
          fit: fit as ControlFit | undefined,
          areaTypes: parseList(str(ctx, "area-types")),
          objectTypes: parseList(str(ctx, "object-types")),
          lineWidth:
            str(ctx, "line-width") !== undefined
              ? parseNumber(str(ctx, "line-width")!, "--line-width", { min: 0 })
              : undefined,
          invert: flag(ctx, "invert") || undefined,
          antialias: flag(ctx, "antialias") ? true : flag(ctx, "no-antialias") ? false : undefined,
          colors,
          background: str(ctx, "background"),
        }),
      };
      let file: string;
      let r;
      if (out === undefined) {
        r = await controlImageProject(project, options);
        file = resolve(project.root, r.file!);
      } else {
        r = await controlImageProject(project, { ...options, save: false });
        file = await writeOut(ctx, out, r.png ?? r.svg);
      }
      const { svg: _svg, png: _png, ...meta } = r;
      void _svg;
      void _png;
      return {
        result: { ...meta, file },
        lines: [
          `${ctx.dryRun && out !== undefined ? "would write" : "wrote"} ${file} (${r.width}×${r.height}, ${r.kind})`,
          `covers world x=${r.worldBounds.x} y=${r.worldBounds.y} width=${r.worldBounds.width} height=${r.worldBounds.height}`,
          `placement: --placement affine --matrix ${[r.worldBounds.width, 0, 0, r.worldBounds.height, r.worldBounds.x, r.worldBounds.y].join(",")}`,
          ...r.warnings.map((w) => `warning: ${w}`),
        ],
      };
    },
  },
  {
    name: "export",
    summary: "export a bundle or a canonical project copy to exports/",
    usage: "atlas export [--format bundle|project] [--embed-assets] [-o exports/…] [--yes]",
    args: [0, 0],
    options: {
      format: { type: "string", description: "bundle (default) or project" },
      "embed-assets": { type: "boolean", description: "bundle: embed images as data URIs" },
      out: { type: "string", short: "o", description: "target under exports/" },
    },
    async run(ctx) {
      const project = await ctx.project();
      const format = str(ctx, "format") ?? "bundle";
      if (format === "bundle") {
        const file = str(ctx, "out") ?? `exports/${project.state().project.id}.bundle.json`;
        const r = await project.exportBundle({
          file,
          embedAssets: flag(ctx, "embed-assets"),
          overwrite: ctx.yes,
          dryRun: ctx.dryRun,
          tool: "cli:export",
        });
        return {
          result: r,
          lines: [`${r.written ? "wrote" : ctx.dryRun ? "would write" : "unchanged"} ${r.file} (${r.bytes} bytes)`],
        };
      }
      if (format !== "project") throw usage("--format expects bundle or project");
      const r = await exportProjectCopy(project, {
        ...(str(ctx, "out") !== undefined ? { target: str(ctx, "out")! } : {}),
        overwrite: ctx.yes,
        dryRun: ctx.dryRun,
        tool: "cli:export",
        clock: ctx.clock,
      });
      return {
        result: r,
        lines: [`${ctx.dryRun ? "would write" : "wrote"} ${r.files.length} files to ${r.dir}`],
      };
    },
  },
  {
    name: "import",
    summary: "create a project directory from a bundle",
    usage: "atlas import <bundle.json> [--format bundle] [-p dir] [--yes]",
    args: [1, 1],
    options: { format: { type: "string", description: "bundle (only format)" } },
    async run(ctx) {
      if ((str(ctx, "format") ?? "bundle") !== "bundle") throw usage("--format expects bundle");
      const dir = resolve(ctx.cwd, str(ctx, "project") ?? ".");
      const text = await parseJsonArg(ctx.args[0]!, "bundle", ctx.cwd, ctx.stdin);
      if (!ctx.dryRun) await mkdir(dir, { recursive: true });
      const exists = await readdir(dir).then(
        () => true,
        () => false,
      );
      if (!exists) return { result: { root: dir, dryRun: true }, lines: [`would create a project in ${dir}`] };
      const r = await writeProjectFromBundle(dir, text, {
        overwrite: ctx.yes,
        dryRun: ctx.dryRun,
        tool: "cli:import",
        clock: ctx.clock,
      });
      return {
        result: r,
        diagnostics: r.diagnostics,
        lines: [`${ctx.dryRun ? "would write" : "wrote"} ${r.files.length} files to ${r.root}; revision ${r.revision}`],
      };
    },
  },
  {
    name: "selftest",
    summary: "run the library self-test",
    usage: "atlas selftest",
    args: [0, 0],
    options: {},
    async run() {
      const report = selfTest();
      const failed = report.checks.filter((c) => !c.ok);
      return {
        result: { version: ATLAS_VERSION, ...report },
        lines: [
          ...failed.map((c) => `FAIL ${c.module}: ${c.name}: ${c.message}`),
          `self-test ${report.ok ? "ok" : "FAILED"} (${report.checks.length} checks)`,
        ],
        exit: report.ok ? 0 : 1,
      };
    },
  },
];
