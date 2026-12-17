/**
 * @module core/logger
 * Replaceable logging interface (ADR-0011). The library never writes to the
 * console itself; consumers inject a Logger. Default is silent.
 * @since 0.1.0
 */

export type LogContext = Readonly<Record<string, unknown>>;
export type LogFn = (message: string, context?: LogContext) => void;

export interface Logger {
  debug: LogFn;
  info: LogFn;
  warn: LogFn;
  error: LogFn;
}

export const LOG_LEVELS = ["debug", "info", "warn", "error", "silent"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];
type EmittingLevel = Exclude<LogLevel, "silent">;

const RANK: Readonly<Record<LogLevel, number>> = { debug: 0, info: 1, warn: 2, error: 3, silent: 4 };

const noop: LogFn = () => {};

export const silentLogger: Logger = Object.freeze({ debug: noop, info: noop, warn: noop, error: noop });

export function isLogLevel(value: unknown): value is LogLevel {
  return typeof value === "string" && (LOG_LEVELS as readonly string[]).includes(value);
}

/**
 * Wraps a logger so that
 * - messages below `level` are dropped,
 * - a throwing logger never breaks Atlas,
 * - `baseContext` (e.g. `{ module: "runtime" }`) is merged into every entry.
 */
export function createLogger(
  target: Logger | null | undefined,
  options: { level?: LogLevel; baseContext?: LogContext } = {},
): Logger {
  if (!target) return silentLogger;
  const threshold = RANK[options.level ?? "debug"];
  const base = options.baseContext;
  const make = (lvl: EmittingLevel): LogFn => {
    if (RANK[lvl] < threshold) return noop;
    return (message, context) => {
      const merged = base ? { ...base, ...context } : context;
      try {
        target[lvl](message, merged);
      } catch {
        // A failing logger must never change Atlas behaviour.
      }
    };
  };
  return { debug: make("debug"), info: make("info"), warn: make("warn"), error: make("error") };
}

/** Derives a logger that adds context (e.g. module name) to each entry. */
export function childLogger(parent: Logger, context: LogContext): Logger {
  const wrap =
    (fn: LogFn): LogFn =>
    (message, ctx) =>
      fn(message, { ...context, ...ctx });
  return { debug: wrap(parent.debug), info: wrap(parent.info), warn: wrap(parent.warn), error: wrap(parent.error) };
}
