/**
 * @module renderer/scene/style
 * Scene theme (defaults for unstyled content) and style resolution:
 * theme ← type style ← object style ← state overlays (type, then object).
 * @since 0.1.0
 */

import type { ProjectDefinition, Style, StyleProps, StyleRef } from "../../core/model/types.js";
import type { Vec2 } from "../../core/geometry/vec.js";

export type MarkerShape = "circle" | "square" | "diamond" | "pin" | "icon";

/** A style with every presentation property filled in. */
export interface ResolvedStyle {
  readonly marker: {
    readonly shape: MarkerShape;
    readonly size: number;
    readonly fill: string;
    readonly stroke: string;
    readonly strokeWidth: number;
    readonly icon?: string;
    readonly opacity: number;
  };
  readonly line: {
    readonly stroke: string;
    readonly width: number;
    readonly dash?: readonly number[];
    readonly opacity: number;
    readonly cap: "butt" | "round" | "square";
    readonly join: "miter" | "round" | "bevel";
  };
  readonly fill: { readonly color: string; readonly opacity: number };
  readonly label: {
    readonly show: "always" | "hover" | "never";
    readonly font: string;
    readonly size: number;
    readonly weight: number | string;
    readonly color: string;
    readonly halo?: string;
    readonly offset: Vec2;
  };
}

export interface SceneTheme {
  /** Canvas colour behind everything. */
  readonly background: string;
  /** Defaults for objects without (complete) styles. */
  readonly object: ResolvedStyle;
  /** Defaults for areas without (complete) styles. */
  readonly area: ResolvedStyle;
  readonly grid: { readonly stroke: string; readonly width: number; readonly opacity: number };
  /** Colours of diagnostic outlines and debug text. */
  readonly diagnostics: { readonly error: string; readonly warning: string };
  readonly debug: { readonly color: string; readonly font: string; readonly size: number };
  readonly missingAsset: { readonly fill: string; readonly stroke: string; readonly text: string };
}

const BASE_LABEL: ResolvedStyle["label"] = {
  show: "hover",
  font: "sans-serif",
  size: 12,
  weight: 400,
  color: "#1a202c",
  halo: "#ffffff",
  offset: [0, 0],
};

export const DEFAULT_THEME: SceneTheme = {
  background: "#e9eef2",
  object: {
    marker: { shape: "circle", size: 10, fill: "#4a5568", stroke: "#ffffff", strokeWidth: 1.5, opacity: 1 },
    line: { stroke: "#4a5568", width: 2, opacity: 1, cap: "round", join: "round" },
    fill: { color: "#4a5568", opacity: 0.25 },
    label: BASE_LABEL,
  },
  area: {
    marker: { shape: "circle", size: 10, fill: "#718096", stroke: "#ffffff", strokeWidth: 1.5, opacity: 1 },
    line: { stroke: "#718096", width: 1, opacity: 0.8, cap: "round", join: "round" },
    fill: { color: "#718096", opacity: 0.15 },
    label: { ...BASE_LABEL, show: "never" },
  },
  grid: { stroke: "#5a6b7b", width: 1, opacity: 0.25 },
  diagnostics: { error: "#d62828", warning: "#f08c00" },
  debug: { color: "#7b2cbf", font: "monospace", size: 10 },
  missingAsset: { fill: "#f6e7e7", stroke: "#d62828", text: "#9b1c1c" },
};

/** Deep-merges a theme override into the default theme. */
export function createTheme(override: DeepPartial<SceneTheme> = {}): SceneTheme {
  return deepMerge(DEFAULT_THEME, override) as SceneTheme;
}

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends readonly unknown[] ? T[K] : T[K] extends object ? DeepPartial<T[K]> : T[K];
};

export function lookupStyle(ref: StyleRef | undefined, project: ProjectDefinition): Style | undefined {
  if (ref === undefined) return undefined;
  return typeof ref === "string" ? project.styles?.[ref] : ref;
}

/**
 * Resolves the effective style. `layers` are ordered from general to
 * specific (e.g. [typeStyle, objectStyle]). Then, for each active state in
 * order (e.g. ["current", "hover"]), the state overlays of all layers are
 * applied in the same order.
 */
export function resolveStyle(
  base: ResolvedStyle,
  layers: readonly (Style | undefined)[],
  states: string | readonly string[] | undefined,
): ResolvedStyle {
  let out: ResolvedStyle = base;
  for (const s of layers) if (s) out = mergeProps(out, s);
  const list = states === undefined ? [] : typeof states === "string" ? [states] : states;
  for (const st of list) for (const s of layers) if (s?.states?.[st]) out = mergeProps(out, s.states[st]);
  return out;
}

function mergeProps(base: ResolvedStyle, p: StyleProps): ResolvedStyle {
  return {
    marker: p.marker ? { ...base.marker, ...p.marker } : base.marker,
    line: p.line ? { ...base.line, ...p.line } : base.line,
    fill: p.fill ? { ...base.fill, ...p.fill } : base.fill,
    label: p.label ? { ...base.label, ...p.label } : base.label,
  };
}

function deepMerge(base: unknown, over: unknown): unknown {
  if (over === undefined) return base;
  if (typeof base !== "object" || base === null || Array.isArray(base)) return over;
  if (typeof over !== "object" || over === null || Array.isArray(over)) return over;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(over)) out[k] = deepMerge(out[k], v);
  return out;
}
