/**
 * @module tools/cli/parse
 * Parsers for CLI values ("x,y", "x,y,w,h", lists, booleans, JSON or file).
 * Every failure is ATLAS_ARGUMENT_INVALID (exit code 2).
 * @since 0.4.0
 */

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { AtlasError, type Rect, type Vec2 } from "atlas-kartographer";

export const usage = (message: string, details?: Record<string, unknown>): AtlasError =>
  new AtlasError("ATLAS_ARGUMENT_INVALID", message, {
    ...(details ? { details } : {}),
    hint: "Run 'atlas help' or 'atlas <command> --help'.",
  });

const numbers = (text: string, n: number, name: string): number[] => {
  const parts = text.split(",").map((s) => s.trim());
  const values = parts.map(Number);
  if (parts.length !== n || parts.some((p) => p === "") || values.some((v) => !Number.isFinite(v))) {
    throw usage(`${name} expects ${n} comma-separated numbers, got '${text}'`);
  }
  return values;
};

export const parsePoint = (text: string, name = "point"): Vec2 => numbers(text, 2, name) as unknown as Vec2;

export function parseRect(text: string, name = "rectangle"): Rect {
  const [x, y, width, height] = numbers(text, 4, name) as [number, number, number, number];
  if (!(width > 0 && height > 0)) throw usage(`${name} needs a positive width and height`);
  return { x, y, width, height };
}

export const parseList = (text: string | undefined): string[] | undefined =>
  text === undefined
    ? undefined
    : text
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

export function parseNumber(text: string, name: string, o: { integer?: boolean; min?: number } = {}): number {
  const v = Number(text);
  if (
    text.trim() === "" ||
    !Number.isFinite(v) ||
    (o.integer && !Number.isInteger(v)) ||
    (o.min !== undefined && v < o.min)
  ) {
    throw usage(
      `${name} expects ${o.integer ? "an integer" : "a number"}${o.min !== undefined ? ` >= ${o.min}` : ""}, got '${text}'`,
    );
  }
  return v;
}

export function parseBool(text: string, name: string): boolean {
  if (text === "true") return true;
  if (text === "false") return false;
  throw usage(`${name} expects true or false, got '${text}'`);
}

/** "x,y:d" → { point, distance } */
export function parsePointDistance(text: string, name: string): { point: Vec2; distance: number } {
  const i = text.lastIndexOf(":");
  if (i < 0) throw usage(`${name} expects x,y:distance, got '${text}'`);
  return { point: parsePoint(text.slice(0, i), name), distance: parseNumber(text.slice(i + 1), name, { min: 0 }) };
}

/** `k=v` pairs; values are parsed as JSON if possible, else kept as strings. */
export function parseMeta(pairs: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const pair of pairs) {
    const i = pair.indexOf("=");
    if (i <= 0) throw usage(`--meta expects key=value, got '${pair}'`);
    const raw = pair.slice(i + 1);
    let value: unknown = raw;
    try {
      value = JSON.parse(raw);
    } catch {
      // plain string
    }
    out[pair.slice(0, i)] = value;
  }
  return out;
}

/** Inline JSON, `-` for stdin text, or a file path (relative to cwd). */
export async function parseJsonArg(
  text: string,
  name: string,
  cwd: string,
  stdin?: () => Promise<string>,
): Promise<unknown> {
  let source = text;
  const trimmed = text.trim();
  if (trimmed === "-") {
    if (!stdin) throw usage(`${name}: stdin is not available`);
    source = await stdin();
  } else if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
    try {
      source = await readFile(resolve(cwd, text), "utf8");
    } catch {
      throw new AtlasError("ATLAS_ASSET_MISSING", `${name}: file '${text}' cannot be read`, {
        details: { file: text },
      });
    }
  }
  try {
    return JSON.parse(source);
  } catch (e) {
    throw usage(`${name}: invalid JSON (${(e as Error).message})`);
  }
}
