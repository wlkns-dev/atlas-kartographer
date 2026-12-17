#!/usr/bin/env node
// `atlas-mcp` MCP server over STDIO (docs/mcp/MCP-VERTRAG.md). stdout is protocol only.
import { runMcpServer } from "../dist/mcp/stdio.js";

const code = await runMcpServer(process.argv.slice(2), {
  stdout: process.stdout,
  stderr: process.stderr,
  cwd: process.cwd(),
});
if (code !== undefined) process.exitCode = code;
