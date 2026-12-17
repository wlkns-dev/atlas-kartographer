#!/usr/bin/env node
// `atlas` command line (docs/design/CLI.md). Logic lives in dist/cli/main.js.
import { readFileSync } from "node:fs";
import { runCli } from "../dist/cli/main.js";

const stdin = () => Promise.resolve(readFileSync(0, "utf8"));
const code = await runCli(process.argv.slice(2), {
  stdout: (s) => process.stdout.write(s),
  stderr: (s) => process.stderr.write(s),
  cwd: process.cwd(),
  stdin,
});
process.exitCode = code;
