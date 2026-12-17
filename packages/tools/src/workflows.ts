/**
 * @module tools/workflows
 * Project workflows shared by the CLI and the MCP server, so both front
 * ends behave the same (docs/design/CLI.md, docs/mcp/MCP-VERTRAG.md).
 * @since 0.4.0
 */

import { mkdir, readFile, stat } from "node:fs/promises";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AtlasError,
  collectAssetPaths,
  createAtlas,
  createBundle,
  hasErrors,
  type Atlas,
  type MapDefinition,
} from "atlas-kartographer";
import {
  createProject,
  identifyImage,
  openProject,
  writeProjectFromBundle,
  type ProjectDirectory,
} from "./project/index.js";

const templatesDir = fileURLToPath(new URL("../templates/", import.meta.url));

export type ProjectTemplate = "empty" | "neutral";

export function mapOf(project: ProjectDirectory, id: string): MapDefinition {
  const map = project.state().maps.find((m) => m.id === id);
  if (!map) {
    throw new AtlasError("ATLAS_MAP_UNKNOWN", `Unknown map '${id}'`, {
      details: { map: id, known: project.state().maps.map((m) => m.id) },
      hint: "List the maps with 'atlas map list' (MCP: atlas_project_inspect).",
    });
  }
  return map;
}

/** First free id `<prefix>-<n>` among the objects, areas and regions of a map. */
export function uniqueId(project: ProjectDirectory, mapId: string, prefix: string): string {
  const map = mapOf(project, mapId);
  const taken = new Set([...map.objects, ...map.areas, ...map.regions].map((x) => x.id));
  let i = 1;
  while (taken.has(`${prefix}-${i}`)) i++;
  return `${prefix}-${i}`;
}

/** An atlas instance on the current project state; fails if the project has validation errors. */
export function atlasFor(project: ProjectDirectory): Atlas {
  const atlas = createAtlas();
  const diagnostics = atlas.loadProject(project.state().project, project.state().maps);
  if (hasErrors(diagnostics)) {
    throw new AtlasError("ATLAS_VALIDATION_FAILED", "The project has validation errors; fix them first", {
      details: { diagnostics: diagnostics.filter((d) => d.severity === "error").slice(0, 20) },
      hint: "Run 'atlas validate' (MCP: atlas_validate).",
    });
  }
  return atlas;
}

export interface ProjectOverview {
  readonly root: string;
  readonly id: string;
  readonly name: string;
  readonly revision: string;
  readonly maps: readonly {
    id: string;
    name: string;
    bounds: MapDefinition["bounds"];
    regions: string[];
    layers: string[];
    objects: number;
    areas: number;
  }[];
  readonly objectTypes: readonly string[];
  readonly areaTypes: readonly string[];
  readonly styles: readonly string[];
  readonly diagnostics: { readonly errors: number; readonly warnings: number; readonly info: number };
}

export function inspectProject(p: ProjectDirectory): ProjectOverview {
  const { project, maps } = p.state();
  const diagnostics = p.diagnostics();
  const count = (s: string) => diagnostics.filter((d) => d.severity === s).length;
  return {
    root: p.root,
    id: project.id,
    name: project.name,
    revision: p.revision(),
    maps: maps.map((m) => ({
      id: m.id,
      name: m.name,
      bounds: m.bounds,
      regions: m.regions.map((r) => r.id),
      layers: m.layers.map((l) => l.id),
      objects: m.objects.length,
      areas: m.areas.length,
    })),
    objectTypes: (project.objectTypes ?? []).map((t) => t.id),
    areaTypes: (project.areaTypes ?? []).map((t) => t.id),
    styles: Object.keys(project.styles ?? {}),
    diagnostics: { errors: count("error"), warnings: count("warning"), info: count("info") },
  };
}

/** Width and height of a project asset, read from its content. */
export async function assetSize(project: ProjectDirectory, asset: string): Promise<{ width: number; height: number }> {
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await readFile(await project.sandbox.resolve(asset)));
  } catch (e) {
    if (e instanceof AtlasError) throw e;
    throw new AtlasError("ATLAS_ASSET_MISSING", `Asset '${asset}' does not exist`, {
      details: { asset },
      hint: "Put the image into the project (CLI: 'atlas asset add <file>').",
    });
  }
  const info = identifyImage(bytes);
  if (!info?.width || !info.height) {
    throw new AtlasError("ATLAS_ARGUMENT_INVALID", `Cannot read the size of '${asset}'`, {
      details: { asset },
      hint: "Pass the image size explicitly (CLI: --image-size w,h; MCP: width and height).",
    });
  }
  return { width: info.width, height: info.height };
}

/** Project id from a directory name: lower case, letters first. */
export const slugOf = (dir: string): string =>
  basename(dir)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^[^a-z]+/, "")
    .replace(/-+$/, "") || "project";

export interface InitProjectOptions {
  readonly template?: ProjectTemplate;
  readonly id?: string;
  readonly name?: string;
  readonly clock?: () => Date;
  readonly tool: string;
}

/** Creates a project in `dir` (created if needed; must be empty). */
export async function initProject(
  dir: string,
  options: InitProjectOptions,
): Promise<{ root: string; template: ProjectTemplate; files: readonly string[] }> {
  const template = options.template ?? "empty";
  await mkdir(dir, { recursive: true });
  const clock = options.clock ? { clock: options.clock } : {};
  if (template === "neutral") {
    const bundle = await readFile(`${templatesDir}neutral.bundle.json`, "utf8");
    const r = await writeProjectFromBundle(dir, bundle, { tool: options.tool, ...clock });
    const set: Record<string, string> = {};
    if (options.name !== undefined) set.name = options.name;
    if (options.id !== undefined) set.id = options.id;
    if (Object.keys(set).length) {
      const opened = await openProject(dir, clock);
      if (opened.ok) await opened.project.apply([{ op: "project.update", set }], { tool: options.tool });
    }
    return { root: r.root, template, files: r.files };
  }
  const root = await createProject(dir, {
    id: options.id ?? slugOf(dir),
    name: options.name ?? basename(dir),
    ...clock,
  });
  return { root, template, files: ["atlas.project.json"] };
}

export interface ExportCopyOptions {
  /** Target directory under `exports/`. Default `exports/<project id>`. */
  readonly target?: string;
  readonly overwrite?: boolean;
  readonly dryRun?: boolean;
  readonly tool: string;
  readonly clock?: () => Date;
}

/** Writes a canonical copy of the project (with assets) under `exports/`. */
export async function exportProjectCopy(
  project: ProjectDirectory,
  options: ExportCopyOptions,
): Promise<{ dir: string; files: readonly string[]; dryRun: boolean }> {
  const target = options.target ?? `exports/${project.state().project.id}`;
  if (!/^exports\/[^/]/.test(target)) {
    throw new AtlasError("ATLAS_PATH_OUTSIDE_PROJECT", `Exports are written under 'exports/' only, not '${target}'`, {
      details: { target },
    });
  }
  const dir = await project.sandbox.resolve(target);
  const bytes = new Map<string, Uint8Array>();
  for (const path of collectAssetPaths(project.state())) {
    try {
      bytes.set(path, new Uint8Array(await readFile(await project.sandbox.resolve(path))));
    } catch {
      // createBundle reports missing assets
    }
  }
  const bundle = createBundle(project.state(), { embedAssets: (p) => bytes.get(p) });
  const dryRun = options.dryRun === true;
  if (!dryRun) await mkdir(dir, { recursive: true });
  else if (!(await stat(dir).catch(() => undefined))) return { dir: target, files: [], dryRun };
  const r = await writeProjectFromBundle(dir, bundle, {
    overwrite: options.overwrite === true,
    dryRun,
    tool: options.tool,
    ...(options.clock ? { clock: options.clock } : {}),
    journal: false,
  });
  return { dir: target, files: r.files, dryRun };
}
