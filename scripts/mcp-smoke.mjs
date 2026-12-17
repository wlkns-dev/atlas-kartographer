/* global setInterval, clearInterval */
/**
 * Smoke test of the built MCP server over real STDIO (npm run smoke):
 * starts bin/atlas-mcp.js on a copy of the neutral example with debug
 * logging and checks that every stdout line is a JSON-RPC message and
 * every request is answered.
 */
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "atlas-mcp-smoke-"));
cpSync(join(root, "examples", "neutral-archipelago"), dir, { recursive: true });

const requests = [
  {
    method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smoke", version: "1" } },
  },
  { method: "tools/list" },
  { method: "resources/list" },
  { method: "tools/call", params: { name: "atlas_project_inspect", arguments: {} } },
  { method: "tools/call", params: { name: "atlas_validate", arguments: { strict: true } } },
  { method: "tools/call", params: { name: "atlas_map_preview", arguments: { map: "archipelago", width: 300 } } },
  { method: "tools/call", params: { name: "atlas_object_query", arguments: { map: "nowhere" } } },
  { method: "resources/read", params: { uri: "atlas://guide" } },
];

const child = spawn(
  process.execPath,
  [join(root, "packages/tools/bin/atlas-mcp.js"), "-p", dir, "--log-level", "debug"],
  {
    stdio: ["pipe", "pipe", "pipe"],
  },
);
let out = "";
let err = "";
child.stdout.on("data", (c) => (out += c));
child.stderr.on("data", (c) => (err += c));

const fail = (message) => {
  console.error(`mcp smoke: ${message}\nstderr:\n${err}`);
  child.kill();
  rmSync(dir, { recursive: true, force: true });
  process.exit(1);
};

const send = (m) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
send({ id: 0, ...requests[0] });
send({ method: "notifications/initialized" });
requests.slice(1).forEach((r, i) => send({ id: i + 1, ...r }));

const deadline = Date.now() + 20000;
const timer = setInterval(() => {
  const lines = out.split("\n").filter(Boolean);
  if (lines.length < requests.length && Date.now() < deadline) return;
  clearInterval(timer);
  const ids = new Set();
  for (const line of lines) {
    let m;
    try {
      m = JSON.parse(line);
    } catch {
      fail(`stdout line is not JSON: ${line.slice(0, 200)}`);
    }
    if (m.jsonrpc !== "2.0") fail(`not JSON-RPC 2.0: ${line.slice(0, 200)}`);
    if (m.error) fail(`protocol error: ${JSON.stringify(m.error)}`);
    ids.add(m.id);
  }
  for (let i = 0; i < requests.length; i++) if (!ids.has(i)) fail(`no response to request ${i}`);
  const logs = err.split("\n").filter(Boolean);
  for (const line of logs) JSON.parse(line);
  child.stdin.end();
  child.kill();
  rmSync(dir, { recursive: true, force: true });
  console.log(`mcp smoke ok (${lines.length} messages, ${logs.length} log lines on stderr)`);
}, 50);
