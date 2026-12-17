/**
 * @module tools/mcp
 * The Atlas MCP server (ATLAS-016, docs/mcp/MCP-VERTRAG.md).
 * @since 0.4.0
 */

export { createAtlasMcpServer, type AtlasMcpServer, type AtlasMcpServerOptions } from "./server.js";
export { runMcpServer, MCP_USAGE, type McpCliIO } from "./stdio.js";
export { TOOLS, MAX_BATCH_OPERATIONS, MAX_STORED_PREVIEWS, type ToolDefinition, type McpSession } from "./tools.js";
export { AGENT_GUIDE } from "./guide.js";
