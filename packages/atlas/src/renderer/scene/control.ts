/**
 * @module renderer/scene/control
 * Control images (ATLAS-027): plain masks, line drawings and segment maps of
 * a map or a part of it, as templates for image generators (e.g. ControlNet)
 * or as game masks. No labels, markers, styles or backgrounds. Size and
 * aspect ratio are chosen by the consumer; the result says which world
 * rectangle the image covers, so a generated picture can be placed back as a
 * region background with `placement: { type: "rect", bounds }`. DOM-free.
 * @since 0.7.0
 */

import { AtlasError } from "../../core/errors.js";
import { applyAffine, invertAffine, type Affine } from "../../core/geometry/affine.js";
import type { Geometry } from "../../core/geometry/types.js";
import type { Rect, Vec2 } from "../../core/geometry/vec.js";
import type { ProjectState } from "../../core/model/types.js";
import { fitTargetBounds, type FitTarget } from "../view/logic.js";
import { escapeXml, num } from "./svg.js";

/** `mask`: selected shapes white on black. `lines`: their outlines and lines. `segments`: one colour per type. */
export type ControlKind = "mask" | "lines" | "segments";
/** How the section fills an image of another aspect ratio. */
export type ControlFit = "contain" | "cover" | "stretch";

export const CONTROL_KINDS: readonly ControlKind[] = ["mask", "lines", "segments"];
export const CONTROL_FITS: readonly ControlFit[] = ["contain", "cover", "stretch"];
export const MAX_CONTROL_SIZE = 8192;
export const DEFAULT_CONTROL_SIZE = 1024;

export interface ControlImageOptions {
  readonly map: string;
  /** Default "mask". */
  readonly kind?: ControlKind;
  /** Section: whole map (default), region, objects, areas or a world rectangle. */
  readonly view?: FitTarget;
  /** Pixel size (1 to 8192). One side given: the other follows the section. None: 1024 on the long side. */
  readonly width?: number;
  readonly height?: number;
  /** Only when width and height are both given. Default "contain" (whole section visible, no distortion). */
  readonly fit?: ControlFit;
  /** Area types to draw, later ones on top. Default: every area type used on the map. */
  readonly areaTypes?: readonly string[];
  /** Object types to draw (polygons and lines; points are never drawn). Default: none. */
  readonly objectTypes?: readonly string[];
  /** Line width in pixels for `lines` and for line objects. Default 2. */
  readonly lineWidth?: number;
  /** `mask`/`lines`: black on white instead of white on black. */
  readonly invert?: boolean;
  /** Smooth edges. Default: only for `lines`; masks and segments use exact colours. */
  readonly antialias?: boolean;
  /** `segments`: colour per type as `#rrggbb`. Missing types get a fixed palette colour. */
  readonly colors?: Readonly<Record<string, string>>;
  /** `segments`: colour of everything else. Default `#000000`. */
  readonly background?: string;
}

export interface ControlLegendEntry {
  readonly type: string;
  /** "area" or "object" type. */
  readonly source: "area" | "object";
  readonly color: string;
  /** Number of shapes drawn. */
  readonly count: number;
}

export interface ControlImage {
  readonly map: string;
  readonly kind: ControlKind;
  readonly width: number;
  readonly height: number;
  readonly fit: ControlFit;
  /** The requested section. */
  readonly section: Rect;
  /** World rectangle covered by the whole image (differs from section with contain/cover). */
  readonly worldBounds: Rect;
  /** Ready to use as region background placement for a picture generated from this image. */
  readonly placement: { readonly type: "rect"; readonly bounds: Rect };
  readonly projection: { readonly worldToPixel: Affine; readonly pixelToWorld: Affine };
  readonly background: string;
  readonly legend: readonly ControlLegendEntry[];
  readonly svg: string;
  readonly warnings: readonly string[];
}

const invalid = (message: string, details?: Record<string, unknown>, hint?: string) =>
  new AtlasError("ATLAS_ARGUMENT_INVALID", message, {
    ...(details ? { details } : {}),
    ...(hint ? { hint } : {}),
  });

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Fixed, well separated palette for segments; further types get generated colours. */
export const CONTROL_PALETTE: readonly string[] = [
  "#ffffff",
  "#0000ff",
  "#00ff00",
  "#ff0000",
  "#ffff00",
  "#00ffff",
  "#ff00ff",
  "#ff8000",
  "#8000ff",
  "#0080ff",
  "#80ff00",
  "#ff0080",
];

function paletteColor(i: number): string {
  if (i < CONTROL_PALETTE.length) return CONTROL_PALETTE[i]!;
  // Golden-angle hues at two lightness levels: distinct and deterministic.
  const h = ((i * 137.508) % 360) / 60;
  const l = i % 2 ? 0.35 : 0.65;
  const c = (1 - Math.abs(2 * l - 1)) * 0.9;
  const x = c * (1 - Math.abs((h % 2) - 1));
  const [r, g, b] =
    h < 1 ? [c, x, 0] : h < 2 ? [x, c, 0] : h < 3 ? [0, c, x] : h < 4 ? [0, x, c] : h < 5 ? [x, 0, c] : [c, 0, x];
  const m = l - c / 2;
  return `#${[r, g, b]
    .map((v) =>
      Math.round((v + m) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

const checkSize = (v: unknown, name: string): number | undefined => {
  if (v === undefined) return undefined;
  if (!(Number.isInteger(v) && (v as number) >= 1 && (v as number) <= MAX_CONTROL_SIZE))
    throw invalid(`${name} must be an integer between 1 and ${MAX_CONTROL_SIZE}`, { [name]: v });
  return v as number;
};

const clamp = (n: number) => Math.min(MAX_CONTROL_SIZE, Math.max(1, Math.round(n)));

/** Pixel size and world → pixel transform for a section. */
export function controlProjection(
  section: Rect,
  o: { width?: number; height?: number; fit?: ControlFit },
): { width: number; height: number; fit: ControlFit; worldToPixel: Affine } {
  const fit = o.fit ?? "contain";
  if (!CONTROL_FITS.includes(fit)) throw invalid(`fit must be one of: ${CONTROL_FITS.join(", ")}`, { fit });
  let width = checkSize(o.width, "width");
  let height = checkSize(o.height, "height");
  const aspect = section.height / section.width;
  if (width === undefined && height === undefined) {
    if (aspect <= 1) {
      width = DEFAULT_CONTROL_SIZE;
      height = clamp(DEFAULT_CONTROL_SIZE * aspect);
    } else {
      height = DEFAULT_CONTROL_SIZE;
      width = clamp(DEFAULT_CONTROL_SIZE / aspect);
    }
  } else if (width === undefined) width = clamp(height! / aspect);
  else if (height === undefined) height = clamp(width * aspect);
  let sx = width / section.width;
  let sy = height! / section.height;
  if (fit !== "stretch") sx = sy = fit === "contain" ? Math.min(sx, sy) : Math.max(sx, sy);
  const cx = section.x + section.width / 2;
  const cy = section.y + section.height / 2;
  return { width, height: height!, fit, worldToPixel: [sx, 0, 0, sy, width / 2 - cx * sx, height! / 2 - cy * sy] };
}

const pathOf = (g: Geometry, toPx: (p: Vec2) => Vec2): string => {
  const pts = (ring: readonly Vec2[], close: boolean) =>
    ring
      .map((p, i) => {
        const [x, y] = toPx(p);
        return `${i ? "L" : "M"}${num(x)} ${num(y)}`;
      })
      .join("") + (close ? "Z" : "");
  if (g.type === "Polygon") return g.coordinates.map((r) => pts(r, true)).join("");
  if (g.type === "LineString") return pts(g.coordinates, false);
  return "";
};

/**
 * Builds a control image as SVG. Throws ATLAS_MAP_UNKNOWN, ATLAS_REF_UNKNOWN
 * (type not defined in the project, section target unknown) or
 * ATLAS_ARGUMENT_INVALID.
 */
export function buildControlImage(state: ProjectState, options: ControlImageOptions): ControlImage {
  if (!options || typeof options.map !== "string") throw invalid("Control image options need 'map'");
  const kind = options.kind ?? "mask";
  if (!CONTROL_KINDS.includes(kind)) throw invalid(`kind must be one of: ${CONTROL_KINDS.join(", ")}`, { kind });
  const map = state.maps.find((m) => m.id === options.map);
  if (!map)
    throw new AtlasError("ATLAS_MAP_UNKNOWN", `Unknown map '${options.map}'`, {
      details: { map: options.map, known: state.maps.map((m) => m.id) },
    });
  const lineWidth = options.lineWidth ?? 2;
  if (!(Number.isFinite(lineWidth) && lineWidth > 0 && lineWidth <= 256))
    throw invalid("lineWidth must be a number above 0 and at most 256", { lineWidth });
  const background = options.background ?? "#000000";
  if (!HEX.test(background)) throw invalid("background must be a colour '#rrggbb'", { background });
  for (const [type, c] of Object.entries(options.colors ?? {}))
    if (!HEX.test(c)) throw invalid(`colour of '${type}' must be '#rrggbb'`, { type, color: c });

  const knownAreaTypes = (state.project.areaTypes ?? []).map((t) => t.id);
  const knownObjectTypes = (state.project.objectTypes ?? []).map((t) => t.id);
  const check = (types: readonly string[], known: readonly string[], what: string) => {
    for (const t of types)
      if (!known.includes(t))
        throw new AtlasError("ATLAS_REF_UNKNOWN", `Unknown ${what} type '${t}'`, {
          details: { type: t, known },
          hint: `Known ${what} types: ${known.join(", ") || "none"}`,
        });
  };
  const used = new Set(map.areas.map((a) => a.type));
  const areaTypes = options.areaTypes ?? [
    ...knownAreaTypes.filter((t) => used.has(t)),
    ...[...used].filter((t) => !knownAreaTypes.includes(t)).sort(),
  ];
  const objectTypes = options.objectTypes ?? [];
  if (options.areaTypes) check(areaTypes, knownAreaTypes, "area");
  check(objectTypes, knownObjectTypes, "object");

  const section = fitTargetBounds(map, options.view ?? "map");
  if (!(section.width > 0 && section.height > 0))
    throw invalid("The section has no area; choose a larger view", { section });
  const { width, height, fit, worldToPixel } = controlProjection(section, options);
  const pixelToWorld = invertAffine(worldToPixel).map((v) => v || 0) as unknown as Affine;
  const [x0, y0] = applyAffine(pixelToWorld, [0, 0]);
  const [x1, y1] = applyAffine(pixelToWorld, [width, height]);
  // Rounded to 1e-9 so that exact sections stay exact (no 100.00000000000001).
  const r9 = (v: number) => Math.round(v * 1e9) / 1e9 || 0;
  const worldBounds = { x: r9(x0), y: r9(y0), width: r9(x1 - x0), height: r9(y1 - y0) };
  const toPx = (p: Vec2) => applyAffine(worldToPixel, p);

  const warnings: string[] = [];
  const invert = options.invert === true;
  const fg = invert ? "#000000" : "#ffffff";
  const bg = kind === "segments" ? background : invert ? "#ffffff" : "#000000";
  const antialias = options.antialias ?? kind === "lines";

  const legend: ControlLegendEntry[] = [];
  const groups: string[] = [];
  const colorIndex = new Map<string, string>();
  let next = 0;
  const colorFor = (type: string) => {
    if (!colorIndex.has(type)) colorIndex.set(type, options.colors?.[type] ?? paletteColor(next++));
    return colorIndex.get(type)!;
  };
  const draw = (source: "area" | "object", type: string, shapes: readonly Geometry[]) => {
    const color = kind === "segments" ? colorFor(type) : fg;
    const parts: string[] = [];
    for (const g of shapes) {
      if (g.type === "Point") continue;
      const d = pathOf(g, toPx);
      const asLine = kind === "lines" || g.type === "LineString";
      parts.push(
        asLine
          ? `<path d="${d}" fill="none" stroke="${color}" stroke-width="${num(lineWidth)}" stroke-linecap="round" stroke-linejoin="round"/>`
          : `<path d="${d}" fill="${color}" fill-rule="evenodd"/>`,
      );
    }
    if (shapes.length === 0) warnings.push(`no ${source}s of type '${type}' on map '${map.id}'`);
    if (parts.length) groups.push(`<g data-atlas-type="${escapeXml(type)}">${parts.join("")}</g>`);
    legend.push({ type, source, color, count: parts.length });
  };
  for (const t of areaTypes)
    draw(
      "area",
      t,
      map.areas.filter((a) => a.type === t).map((a) => a.geometry),
    );
  for (const t of objectTypes) {
    const objs = map.objects.filter((o) => o.type === t);
    const points = objs.filter((o) => o.geometry.type === "Point").length;
    if (points) warnings.push(`${points} point object(s) of type '${t}' are not drawn (markers are left out)`);
    draw(
      "object",
      t,
      objs.map((o) => o.geometry),
    );
  }

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"` +
    `${antialias ? "" : ' shape-rendering="crispEdges"'} data-atlas-map="${escapeXml(map.id)}" data-atlas-control="${kind}">` +
    `<rect width="${width}" height="${height}" fill="${bg}"/>${groups.join("")}</svg>\n`;

  return {
    map: map.id,
    kind,
    width,
    height,
    fit,
    section,
    worldBounds,
    placement: { type: "rect", bounds: worldBounds },
    projection: { worldToPixel, pixelToWorld },
    background: bg,
    legend,
    svg,
    warnings,
  };
}
