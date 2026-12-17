/**
 * @module tools/mcp/server
 * Transport-independent MCP server for one project directory
 * (docs/mcp/MCP-VERTRAG.md). Connect it to a transport, e.g.
 * StdioServerTransport (see ./stdio.ts) or an in-memory transport in tests.
 * @since 0.4.0
 */

import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  AtlasError,
  ATLAS_VERSION,
  generateJsonSchemas,
  generateOperationsSchema,
  isAtlasError,
  printJson,
  serializeDocument,
  silentLogger,
  type Logger,
} from "atlas-kartographer";
import { openProject, PROJECT_FILE, createSandbox, type ProjectDirectory } from "../project/index.js";
import { AGENT_GUIDE } from "./guide.js";
import { TOOLS, type McpSession, type StoredPreview, type ToolDefinition, type ToolOutcome } from "./tools.js";

export interface AtlasMcpServerOptions {
  /** Project directory; fixed for the lifetime of the server. */
  readonly root: string;
  /** Registers no writing tools. */
  readonly readOnly?: boolean;
  readonly logger?: Logger;
  readonly clock?: () => Date;
}

export interface AtlasMcpServer {
  readonly server: McpServer;
  readonly session: McpSession;
  /** Names of the registered tools. */
  readonly tools: readonly string[];
}

const SCHEMA_NAMES: Readonly<Record<string, () => unknown>> = {
  project: () => generateJsonSchemas()["project.schema.json"],
  map: () => generateJsonSchemas()["map.schema.json"],
  "runtime-state": () => generateJsonSchemas()["runtime-state.schema.json"],
  bundle: () => generateJsonSchemas()["bundle.schema.json"],
  operations: () => generateOperationsSchema(),
};

function errorPayload(e: unknown) {
  if (isAtlasError(e)) {
    return {
      code: e.code,
      message: e.message,
      ...(e.details !== undefined ? { details: e.details } : {}),
      ...(e.hint !== undefined ? { hint: e.hint } : {}),
    };
  }
  const errno = e as NodeJS.ErrnoException;
  if (errno && typeof errno.code === "string" && errno.syscall) {
    // File system errors: no absolute paths in the message.
    return { code: "ATLAS_INTERNAL", message: `File system error ${errno.code} (${errno.syscall})` };
  }
  return { code: "ATLAS_INTERNAL", message: e instanceof Error ? e.message : String(e) };
}

const json = (value: unknown) => ({ type: "text" as const, text: JSON.stringify(value) });

/** Creates the server; the project is opened lazily on the first call that needs it. */
export async function createAtlasMcpServer(options: AtlasMcpServerOptions): Promise<AtlasMcpServer> {
  const logger = options.logger ?? silentLogger;
  const clock = options.clock ?? (() => new Date());
  const sandbox = await createSandbox(options.root);
  const readOnly = options.readOnly === true;
  let current: ProjectDirectory | undefined;

  const session: McpSession = {
    root: sandbox.root,
    readOnly,
    clock,
    logger,
    previews: new Map<string, StoredPreview>(),
    reset() {
      current = undefined;
    },
    async project() {
      if (current) {
        const changed = await current.externalChanges();
        if (changed.length) {
          logger.info("project files changed on disk, reloading", { files: changed });
          await current.reload();
        }
        return current;
      }
      const opened = await openProject(sandbox.root, { readOnly, clock });
      if (!opened.ok) {
        const missing = opened.diagnostics.some((d) => d.path === PROJECT_FILE || d.message.includes(PROJECT_FILE));
        throw new AtlasError(
          missing ? "ATLAS_ARGUMENT_INVALID" : "ATLAS_VALIDATION_FAILED",
          missing ? "There is no project in the server directory" : "The project cannot be loaded",
          {
            // No absolute paths towards the client (MCP contract): the root is "."
            details: {
              diagnostics: opened.diagnostics
                .slice(0, 20)
                .map((d) => ({ ...d, message: d.message.split(sandbox.root).join(".") })),
            },
            hint: missing
              ? readOnly
                ? "Start the server on a project directory."
                : "Create one with atlas_project_create."
              : "Fix the files named in the diagnostics.",
          },
        );
      }
      current = opened.project;
      logger.info("project opened", { revision: current.revision() });
      return current;
    },
  };

  const server = new McpServer(
    { name: "atlas-mcp", title: "Atlas", version: ATLAS_VERSION },
    {
      capabilities: { tools: {}, resources: {}, logging: {} },
      instructions:
        "Atlas edits 2D game maps stored as JSON in one project directory. Read atlas://guide first, then atlas_project_inspect.",
    },
  );

  const tools = TOOLS.filter((t) => !readOnly || !t.writes);
  for (const tool of tools) registerTool(server, session, tool);

  // ---- resources
  const text = (uri: string, value: string, mimeType = "application/json") => ({
    contents: [{ uri, mimeType, text: value }],
  });
  const mapIds = async () => (await session.project()).state().maps.map((m) => m.id);
  const mapById = async (id: unknown) => {
    const project = await session.project();
    const map = project.state().maps.find((m) => m.id === id);
    if (!map) throw new AtlasError("ATLAS_MAP_UNKNOWN", `Unknown map '${String(id)}'`, { details: { map: id } });
    return map;
  };
  const listMaps = (suffix: string, what: string) => async () => ({
    resources: (await mapIds().catch(() => [])).map((id) => ({
      uri: `atlas://maps/${id}${suffix}`,
      name: `${id}${suffix}`,
      description: `${what} of map ${id}`,
      mimeType: "application/json",
    })),
  });

  server.registerResource(
    "project",
    "atlas://project",
    { title: "Project file", description: "atlas.project.json (canonical)", mimeType: "application/json" },
    async (uri) => text(uri.href, serializeDocument("project", (await session.project()).state().project)),
  );
  server.registerResource(
    "map",
    new ResourceTemplate("atlas://maps/{map}", { list: listMaps("", "Definition") }),
    { title: "Map definition", description: "Map without objects and areas (regions, layers, bounds)" },
    async (uri, { map }) => {
      const { objects: _o, areas: _a, ...rest } = await mapById(map);
      void _o;
      void _a;
      return text(uri.href, printJson(rest));
    },
  );
  server.registerResource(
    "map-objects",
    new ResourceTemplate("atlas://maps/{map}/objects", { list: listMaps("/objects", "Objects") }),
    { title: "Map objects", description: "Static objects of a map" },
    async (uri, { map }) => text(uri.href, printJson((await mapById(map)).objects)),
  );
  server.registerResource(
    "map-areas",
    new ResourceTemplate("atlas://maps/{map}/areas", { list: listMaps("/areas", "Areas") }),
    { title: "Map areas", description: "Areas of a map" },
    async (uri, { map }) => text(uri.href, printJson((await mapById(map)).areas)),
  );
  server.registerResource(
    "types",
    "atlas://types",
    { title: "Types and styles", description: "Object types, area types and styles", mimeType: "application/json" },
    async (uri) => {
      const { objectTypes, areaTypes, styles } = (await session.project()).state().project;
      return text(
        uri.href,
        printJson({ objectTypes: objectTypes ?? [], areaTypes: areaTypes ?? [], styles: styles ?? {} }),
      );
    },
  );
  server.registerResource(
    "schema",
    new ResourceTemplate("atlas://schemas/{name}", {
      list: () => ({
        resources: Object.keys(SCHEMA_NAMES).map((name) => ({
          uri: `atlas://schemas/${name}`,
          name: `${name} schema`,
          mimeType: "application/schema+json",
        })),
      }),
    }),
    { title: "JSON schemas", description: "project, map, runtime-state, bundle, operations" },
    (uri, { name }) => {
      const make = SCHEMA_NAMES[String(name)];
      if (!make) {
        throw new AtlasError("ATLAS_ARGUMENT_INVALID", `Unknown schema '${String(name)}'`, {
          details: { known: Object.keys(SCHEMA_NAMES) },
        });
      }
      return text(uri.href, printJson(make()), "application/schema+json");
    },
  );
  server.registerResource(
    "validation",
    "atlas://validation",
    { title: "Validation report", description: "Current diagnostics of the project", mimeType: "application/json" },
    async (uri) => {
      const project = await session.project();
      return text(uri.href, JSON.stringify({ revision: project.revision(), diagnostics: project.diagnostics() }));
    },
  );
  server.registerResource(
    "preview",
    new ResourceTemplate("atlas://previews/{file}", {
      list: () => ({
        resources: [...session.previews.values()].map((p) => ({ uri: p.uri, name: p.name, mimeType: p.mimeType })),
      }),
    }),
    { title: "Previews", description: `Previews created in this session (last ${20})` },
    (uri) => {
      const p = session.previews.get(uri.href);
      if (!p) {
        throw new AtlasError("ATLAS_ARGUMENT_INVALID", `No preview '${uri.href}'`, {
          hint: "Create one with atlas_map_preview.",
        });
      }
      return {
        contents: [
          typeof p.data === "string"
            ? { uri: p.uri, mimeType: p.mimeType, text: p.data }
            : { uri: p.uri, mimeType: p.mimeType, blob: Buffer.from(p.data).toString("base64") },
        ],
      };
    },
  );
  server.registerResource(
    "guide",
    "atlas://guide",
    { title: "Agent guide", description: "How to work with the Atlas tools", mimeType: "text/markdown" },
    (uri) => text(uri.href, AGENT_GUIDE, "text/markdown"),
  );

  return { server, session, tools: tools.map((t) => t.name) };
}

function registerTool(server: McpServer, session: McpSession, tool: ToolDefinition): void {
  server.registerTool(
    tool.name,
    {
      title: tool.title,
      description: tool.description,
      inputSchema: tool.input,
      annotations: { title: tool.title, ...tool.annotations, openWorldHint: false },
    },
    async (args: Record<string, unknown>) => {
      const started = session.clock().getTime();
      try {
        const outcome: ToolOutcome = await tool.run(session, args);
        const payload = {
          ok: true,
          ...(outcome.revision !== undefined ? { revision: outcome.revision } : {}),
          dryRun: outcome.dryRun ?? false,
          result: outcome.result ?? null,
          changes: outcome.changes ?? [],
          diagnostics: outcome.diagnostics ?? [],
        };
        session.logger.debug("tool ok", { tool: tool.name, ms: session.clock().getTime() - started });
        return {
          content: [json(payload), ...(outcome.content ?? [])],
          structuredContent: payload,
        };
      } catch (e) {
        const error = errorPayload(e);
        (error.code === "ATLAS_INTERNAL" ? session.logger.error : session.logger.info)("tool failed", {
          tool: tool.name,
          code: error.code,
          message: error.message,
        });
        const payload = { ok: false, error };
        return { content: [json(payload)], structuredContent: payload, isError: true };
      }
    },
  );
}
