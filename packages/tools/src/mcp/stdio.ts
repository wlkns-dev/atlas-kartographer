/**
 * @module tools/mcp/stdio
 * `atlas-mcp --project <dir> [--read-only] [--log-level <level>]`: the MCP
 * server over STDIO. stdout carries only the protocol; logs go to stderr as
 * JSON lines (ADR-0011).
 * @since 0.4.0
 */

import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ATLAS_VERSION, LOG_LEVELS, type LogLevel } from "atlas-kartographer";
import { createJsonLinesLogger, type WritableLike } from "../logger.js";
import { createAtlasMcpServer } from "./server.js";

export const MCP_USAGE = `atlas-mcp ${ATLAS_VERSION} – Atlas MCP server (STDIO)

usage: atlas-mcp --project <dir> [--read-only] [--log-level debug|info|warn|error|silent]

  -p, --project <dir>   project directory (fixed for the lifetime of the server; default: cwd)
      --read-only       register no writing tools
      --log-level <l>   logs on stderr as JSON lines (default info)
  -h, --help            show this help
      --version         show the version
`;

export interface McpCliIO {
  readonly stderr: WritableLike;
  readonly stdout: WritableLike;
  readonly cwd: string;
  /** Transport for the protocol; default: process stdin/stdout. */
  readonly transport?: ConstructorParameters<typeof StdioServerTransport>;
}

/** Starts the server. Returns an exit code for usage errors, otherwise undefined while serving. */
export async function runMcpServer(argv: readonly string[], io: McpCliIO): Promise<number | undefined> {
  let values;
  try {
    ({ values } = parseArgs({
      args: [...argv],
      options: {
        project: { type: "string", short: "p" },
        "read-only": { type: "boolean" },
        "log-level": { type: "string" },
        help: { type: "boolean", short: "h" },
        version: { type: "boolean" },
      },
      strict: true,
      allowPositionals: false,
    }));
  } catch (e) {
    io.stderr.write(`error: ${(e as Error).message}\n\n${MCP_USAGE}`);
    return 2;
  }
  if (values.help) {
    io.stderr.write(MCP_USAGE);
    return 0;
  }
  if (values.version) {
    io.stderr.write(`${ATLAS_VERSION}\n`);
    return 0;
  }
  const level = values["log-level"] ?? "info";
  if (!(LOG_LEVELS as readonly string[]).includes(level)) {
    io.stderr.write(`error: --log-level expects ${LOG_LEVELS.join("|")}\n`);
    return 2;
  }
  const logger = createJsonLinesLogger({ level: level as LogLevel, stream: io.stderr });
  const root = resolve(io.cwd, values.project ?? ".");
  let created;
  try {
    created = await createAtlasMcpServer({ root, readOnly: values["read-only"] === true, logger });
  } catch (e) {
    logger.error("cannot start", { message: (e as Error).message });
    return 4;
  }
  const transport = new StdioServerTransport(...(io.transport ?? []));
  await created.server.connect(transport);
  logger.info("atlas-mcp ready", {
    root: created.session.root,
    readOnly: created.session.readOnly,
    tools: created.tools.length,
  });
  return undefined;
}
