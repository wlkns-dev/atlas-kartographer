/**
 * @module tools/cli/main
 * Entry of the `atlas` CLI: argument parsing (node:util parseArgs, strict),
 * project discovery, output (human or `--json`, exactly one document on
 * stdout), logs on stderr and exit codes (docs/design/CLI.md).
 * @since 0.4.0
 */

import { access } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  AtlasError,
  ATLAS_VERSION,
  isAtlasError,
  isLogLevel,
  toAtlasErrorJson,
  type Diagnostic,
  type LogLevel,
} from "atlas-kartographer";
import { createJsonLinesLogger } from "../logger.js";
import { openProject, PROJECT_FILE, type ProjectDirectory } from "../project/index.js";
import { COMMANDS, type Command, type CommandContext, type OptionSpec, type Outcome } from "./commands.js";
import { usage } from "./parse.js";

export interface CliIO {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  readonly cwd: string;
  readonly stdin?: () => Promise<string>;
  readonly clock?: () => Date;
}

export const EXIT = { ok: 0, validation: 1, usage: 2, domain: 3, io: 4, internal: 70 } as const;

/** The project cannot be loaded (broken or missing files): a validation failure, exit 1. */
class ProjectLoadError extends AtlasError {}

const USAGE_CODES = new Set(["ATLAS_ARGUMENT_INVALID", "ATLAS_SCHEMA_INVALID", "ATLAS_ID_INVALID"]);
const IO_CODES = new Set([
  "ATLAS_PATH_OUTSIDE_PROJECT",
  "ATLAS_WRITE_WOULD_OVERWRITE",
  "ATLAS_ASSET_MISSING",
  "ATLAS_ASSET_PATH_INVALID",
]);

/** Exit code for an error (AtlasError code, Node I/O error or anything else). */
export function exitCodeOf(error: unknown): number {
  if (error instanceof ProjectLoadError) return EXIT.validation;
  if (isAtlasError(error)) {
    if (error.code === "ATLAS_INTERNAL") return EXIT.internal;
    if (USAGE_CODES.has(error.code)) return EXIT.usage;
    if (IO_CODES.has(error.code)) return EXIT.io;
    return EXIT.domain;
  }
  if (error && typeof (error as NodeJS.ErrnoException).code === "string" && (error as NodeJS.ErrnoException).syscall) {
    return EXIT.io;
  }
  return EXIT.internal;
}

const GLOBAL_OPTIONS: Record<string, OptionSpec> = {
  project: {
    type: "string",
    short: "p",
    description: "project directory (default: nearest atlas.project.json upwards)",
  },
  json: { type: "boolean", description: "machine-readable output: one JSON document on stdout" },
  "dry-run": { type: "boolean", description: "simulate writing commands" },
  "log-level": { type: "string", description: "debug|info|warn|error|silent (default warn; logs go to stderr)" },
  yes: { type: "boolean", short: "y", description: "allow overwriting existing files" },
  help: { type: "boolean", short: "h", description: "show help" },
};

function findCommand(positionals: readonly string[]): { command: Command; rest: string[] } | undefined {
  for (const n of [2, 1]) {
    const name = positionals.slice(0, n).join(" ");
    const command = COMMANDS.find((c) => c.name === name);
    if (command) return { command, rest: positionals.slice(n) };
  }
  return undefined;
}

const optionHelp = (options: Record<string, OptionSpec>) =>
  Object.entries(options).map(
    ([k, o]) =>
      `  ${o.short ? `-${o.short}, ` : "    "}--${k}${o.type === "string" ? " <value>" : ""}`.padEnd(34) +
      o.description,
  );

export function helpText(command?: Command): string {
  if (command) {
    return [
      `usage: ${command.usage}`,
      "",
      command.summary,
      "",
      "options:",
      ...optionHelp(command.options),
      "",
      "global options:",
      ...optionHelp(GLOBAL_OPTIONS),
      "",
    ].join("\n");
  }
  const width = Math.max(...COMMANDS.map((c) => c.name.length));
  return [
    `atlas ${ATLAS_VERSION} – Atlas map projects on the command line`,
    "",
    "usage: atlas <command> [arguments] [options]",
    "",
    "commands:",
    ...COMMANDS.map((c) => `  ${c.name.padEnd(width)}  ${c.summary}`),
    "",
    "global options:",
    ...optionHelp(GLOBAL_OPTIONS),
    "",
    "exit codes: 0 ok, 1 validation errors, 2 usage, 3 domain error, 4 file/path error, 70 internal",
    "",
  ].join("\n");
}

async function findProjectRoot(start: string): Promise<string | undefined> {
  let dir = resolve(start);
  for (;;) {
    try {
      await access(join(dir, PROJECT_FILE));
      return dir;
    } catch {
      const parent = dirname(dir);
      if (parent === dir) return undefined;
      dir = parent;
    }
  }
}

const formatDiagnostic = (d: Diagnostic): string =>
  `${d.severity} ${d.code}: ${d.message}${d.file || d.path ? ` (${[d.file ?? d.map, d.path].filter(Boolean).join(" ")})` : ""}${d.hint ? `\n  hint: ${d.hint}` : ""}`;

/** Runs the CLI and returns the exit code. Never throws. */
export async function runCli(argv: readonly string[], io: CliIO): Promise<number> {
  let json = argv.includes("--json");
  const emit = (doc: unknown) => io.stdout(`${JSON.stringify(doc, null, 2)}\n`);
  const fail = (error: unknown, diagnostics: readonly Diagnostic[] = []): number => {
    const err = toAtlasErrorJson(error);
    const exit = exitCodeOf(error);
    const fromDetails = (err.details as { diagnostics?: Diagnostic[] } | undefined)?.diagnostics ?? [];
    const all = [...diagnostics, ...fromDetails];
    if (json) {
      emit({ ok: false, error: err, ...(all.length ? { diagnostics: all } : {}) });
    } else {
      io.stderr(`error ${err.code}: ${err.message}\n`);
      for (const d of all.slice(0, 20)) io.stderr(`  ${formatDiagnostic(d)}\n`);
      if (err.hint) io.stderr(`  hint: ${err.hint}\n`);
    }
    return exit;
  };

  try {
    const pre = parseArgs({
      args: [...argv],
      options: { ...toParseOptions(GLOBAL_OPTIONS), version: { type: "boolean" } },
      strict: false,
      allowPositionals: true,
    });
    const positionals = pre.positionals;
    if (pre.values.version) {
      if (json) emit({ ok: true, result: { version: ATLAS_VERSION } });
      else io.stdout(`${ATLAS_VERSION}\n`);
      return EXIT.ok;
    }
    if (positionals.length === 0 || positionals[0] === "help") {
      const topic = positionals[0] === "help" ? findCommand(positionals.slice(1))?.command : undefined;
      io.stdout(helpText(topic));
      return positionals.length === 0 && !pre.values.help ? EXIT.usage : EXIT.ok;
    }
    const found = findCommand(positionals);
    if (!found)
      throw usage(`Unknown command '${positionals.slice(0, 2).join(" ")}'`, { known: COMMANDS.map((c) => c.name) });
    const { command } = found;
    let parsed;
    try {
      parsed = parseArgs({
        args: [...argv],
        options: toParseOptions({ ...GLOBAL_OPTIONS, ...command.options }),
        strict: true,
        allowPositionals: true,
      });
    } catch (e) {
      throw usage(`${(e as Error).message}`, { command: command.name });
    }
    const values = parsed.values as Record<string, string | boolean | string[] | undefined>;
    json = values.json === true;
    if (values.help) {
      io.stdout(helpText(command));
      return EXIT.ok;
    }
    const args = parsed.positionals.slice(command.name.split(" ").length);
    const [min, max] = command.args;
    if (args.length < min || args.length > max) {
      throw usage(
        `'${command.name}' expects ${min === max ? min : `${min} to ${max === Infinity ? "more" : max}`} argument(s); usage: ${command.usage}`,
      );
    }
    const level = (values["log-level"] as string | undefined) ?? "warn";
    if (!isLogLevel(level)) throw usage(`--log-level expects debug, info, warn, error or silent`);
    const logger = createJsonLinesLogger({
      level: level as LogLevel,
      stream: { write: io.stderr },
      ...(io.clock ? { clock: io.clock } : {}),
    });
    const clock = io.clock ?? (() => new Date());

    let opened: ProjectDirectory | undefined;
    const ctx: CommandContext = {
      name: command.name,
      args,
      opts: values,
      cwd: io.cwd,
      dryRun: values["dry-run"] === true,
      yes: values.yes === true,
      logger,
      clock,
      ...(io.stdin ? { stdin: io.stdin } : {}),
      async project(o = {}) {
        if (opened) return opened;
        const explicit = values.project as string | undefined;
        const root = explicit !== undefined ? resolve(io.cwd, explicit) : await findProjectRoot(io.cwd);
        if (!root) {
          throw usage(`No ${PROJECT_FILE} found in ${io.cwd} or above`, { cwd: io.cwd });
        }
        const r = await openProject(root, { logger, clock, readOnly: o.readOnly === true });
        if (!r.ok) {
          throw new ProjectLoadError("ATLAS_VALIDATION_FAILED", `Project in ${root} cannot be loaded`, {
            details: { diagnostics: r.diagnostics },
          });
        }
        opened = r.project;
        return opened;
      },
    };

    const outcome: Outcome = await command.run(ctx);
    const exit = outcome.exit ?? EXIT.ok;
    if (json) {
      emit({
        ok: exit === EXIT.ok,
        result: outcome.result ?? null,
        ...(outcome.changes ? { changes: outcome.changes } : {}),
        diagnostics: outcome.diagnostics ?? [],
      });
    } else {
      for (const line of outcome.lines ?? []) io.stdout(`${line}\n`);
      for (const d of outcome.diagnostics ?? []) io.stderr(`${formatDiagnostic(d)}\n`);
    }
    return exit;
  } catch (e) {
    return fail(e);
  }
}

function toParseOptions(specs: Record<string, OptionSpec>) {
  return Object.fromEntries(
    Object.entries(specs).map(([k, o]) => [
      k,
      { type: o.type, ...(o.short ? { short: o.short } : {}), ...(o.multiple ? { multiple: true } : {}) },
    ]),
  ) as Record<string, { type: "string" | "boolean"; short?: string; multiple?: boolean }>;
}
