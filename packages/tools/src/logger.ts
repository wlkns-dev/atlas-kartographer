/**
 * @module tools/logger
 * JSON-Lines logger for Node tools. Writes to stderr by default so that
 * stdout stays reserved for command output and the MCP protocol (ADR-0011).
 * @since 0.1.0
 */

import { createLogger, type LogContext, type Logger, type LogLevel } from "atlas-kartographer";

export interface WritableLike {
  write(chunk: string): unknown;
}

export function createJsonLinesLogger(
  options: { level?: LogLevel; stream?: WritableLike; clock?: () => Date } = {},
): Logger {
  const stream = options.stream ?? process.stderr;
  const clock = options.clock ?? (() => new Date());
  const emit =
    (level: string) =>
    (message: string, context?: LogContext): void => {
      const entry = { time: clock().toISOString(), level, message, ...(context ? { context } : {}) };
      stream.write(`${safeStringify(entry)}\n`);
    };
  const sink: Logger = { debug: emit("debug"), info: emit("info"), warn: emit("warn"), error: emit("error") };
  return createLogger(sink, { level: options.level ?? "info" });
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value, (_key, v: unknown) => (typeof v === "bigint" ? v.toString() : v));
  } catch {
    return JSON.stringify({ level: "error", message: "unserializable log entry" });
  }
}
