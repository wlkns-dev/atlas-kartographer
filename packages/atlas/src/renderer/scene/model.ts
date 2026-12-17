/**
 * @module renderer/scene/model
 * `buildSceneModel`: resolves what is visible on one map for a camera and
 * viewport into plain data in screen pixels (no SVG yet). The SVG writer,
 * the MapView (hit testing, incremental updates) and tests build on it.
 * Pure and DOM-free (ADR-0005).
 * @since 0.1.0
 */

import { AtlasError } from "../../core/errors.js";
import { cameraToAffine, fitCamera, type Camera, type Viewport } from "../../core/coords/camera.js";
import { placementToAffine } from "../../core/coords/placement.js";
import { applyAffine, multiplyAffine, type Affine } from "../../core/geometry/affine.js";
import { lineLength, ringCentroid } from "../../core/geometry/algorithms.js";
import type { Geometry } from "../../core/geometry/types.js";
import { boundsOfPoints, type Rect, type Vec2 } from "../../core/geometry/vec.js";
import type { Diagnostic } from "../../core/model/diagnostics.js";
import type { Area, MapDefinition, MapObject, ProjectState, Region } from "../../core/model/types.js";
import { DEFAULT_THEME, lookupStyle, resolveStyle, type ResolvedStyle, type SceneTheme } from "./style.js";

/** Maps a project-relative asset path to an href (URL or data URI); undefined = missing. */
export type AssetHrefResolver = (path: string) => string | undefined;

export interface SceneOptions {
  /** Layer ids to show; overrides `layer.visible`. Default: layers with `visible !== false`. */
  readonly layers?: readonly string[];
  /** Draw areas (default true). */
  readonly showAreas?: boolean;
  /** Draw region background images (default true). */
  readonly showBackgrounds?: boolean;
  /** Grid spacing in world units (default: no grid). */
  readonly grid?: number;
  /** Debug: print ids next to objects and areas. */
  readonly showIds?: boolean;
  /**
   * Additional states per object/area id (e.g. "hover", "selected"), applied
   * after the stored `object.state` in the given order.
   */
  readonly states?: Readonly<Record<string, string | readonly string[]>>;
  /** Outline objects and areas that have diagnostics (only entries with `id`, for this map). */
  readonly diagnostics?: readonly Diagnostic[];
  /** Asset hrefs. Default: the project-relative path itself. */
  readonly assets?: AssetHrefResolver;
  /** Skip items outside the viewport (default true). */
  readonly cull?: boolean;
  /** Prefix of element ids, for several scenes in one document (default "atlas"). */
  readonly idPrefix?: string;
}

export interface SceneInput {
  readonly state: ProjectState;
  readonly map: string;
  readonly viewport: Viewport;
  /** Default: the whole map fitted into the viewport. */
  readonly camera?: Camera;
  readonly theme?: SceneTheme;
  readonly options?: SceneOptions;
}

export type ScreenShape =
  | { readonly type: "Point"; readonly at: Vec2 }
  | { readonly type: "LineString"; readonly points: readonly Vec2[] }
  | { readonly type: "Polygon"; readonly rings: readonly (readonly Vec2[])[] };

export interface SceneLabel {
  readonly text: string;
  /** Baseline anchor point in screen pixels. */
  readonly at: Vec2;
}

export interface SceneItem {
  readonly kind: "object" | "area";
  readonly id: string;
  readonly name: string;
  readonly type: string;
  /** Layer id (objects only). */
  readonly layer?: string;
  /** Primary (last applied) state. */
  readonly state?: string;
  /** All active states in application order. */
  readonly states?: readonly string[];
  readonly interactive: boolean;
  readonly shape: ScreenShape;
  readonly style: ResolvedStyle;
  /** Screen-space bounding box including the marker size. */
  readonly bbox: Rect;
  readonly label?: SceneLabel;
  readonly diagnostic?: "error" | "warning";
}

export interface SceneRegion {
  readonly id: string;
  readonly name: string;
  /** Region bounds as a screen polygon (for placeholders and debugging). */
  readonly outline: readonly Vec2[];
  readonly background?:
    | {
        readonly status: "ok";
        readonly href: string;
        readonly width: number;
        readonly height: number;
        /** image pixel → screen. */
        readonly transform: Affine;
        readonly opacity: number;
      }
    | { readonly status: "missing" | "invalid"; readonly asset: string; readonly reason: string };
}

export interface SceneModel {
  readonly mapId: string;
  readonly mapName: string;
  readonly viewport: Viewport;
  readonly camera: Camera;
  readonly theme: SceneTheme;
  readonly idPrefix: string;
  readonly regions: readonly SceneRegion[];
  readonly grid: readonly (readonly [Vec2, Vec2])[];
  /** Areas in definition order. */
  readonly areas: readonly SceneItem[];
  /** Layers in draw order with their visible objects. */
  readonly layers: readonly { readonly id: string; readonly items: readonly SceneItem[] }[];
  readonly showIds: boolean;
}

const HOVER_LIKE = new Set(["hover", "focus", "selected"]);
const CULL_MARGIN = 64;
const MAX_GRID_LINES = 400;

export function buildSceneModel(input: SceneInput): SceneModel {
  const { state, viewport } = input;
  const o = input.options ?? {};
  const theme = input.theme ?? DEFAULT_THEME;
  const map = state.maps.find((m) => m.id === input.map);
  if (!map) {
    throw new AtlasError("ATLAS_MAP_UNKNOWN", `Unknown map '${input.map}'`, {
      details: { map: input.map },
      hint: `Known: ${state.maps.map((m) => m.id).join(", ")}`,
    });
  }
  const camera = input.camera ?? fitCamera(map.bounds, viewport);
  const toScreen = cameraToAffine(camera, viewport);
  const pt = (p: Vec2): Vec2 => applyAffine(toScreen, p);
  const screenRect: Rect = {
    x: -CULL_MARGIN,
    y: -CULL_MARGIN,
    width: viewport.width + 2 * CULL_MARGIN,
    height: viewport.height + 2 * CULL_MARGIN,
  };
  const visible = (b: Rect) =>
    o.cull === false ||
    (b.x <= screenRect.x + screenRect.width &&
      b.x + b.width >= screenRect.x &&
      b.y <= screenRect.y + screenRect.height &&
      b.y + b.height >= screenRect.y);

  const assets = o.assets ?? ((p: string) => p);
  const severity = diagnosticSeverity(o.diagnostics ?? [], map.id);
  const project = state.project;
  const objectTypes = new Map((project.objectTypes ?? []).map((t) => [t.id, t]));
  const areaTypes = new Map((project.areaTypes ?? []).map((t) => [t.id, t]));

  const item = (
    kind: SceneItem["kind"],
    def: MapObject | Area,
    base: ResolvedStyle,
    typeStyle: ReturnType<typeof lookupStyle>,
    layer: string | undefined,
  ): SceneItem | undefined => {
    const stored = "state" in def && typeof def.state === "string" ? [def.state] : [];
    const extra = o.states?.[def.id];
    const list = [...new Set([...stored, ...(extra === undefined ? [] : typeof extra === "string" ? [extra] : extra)])];
    const st = list.length ? list : undefined;
    const style = withIconHref(resolveStyle(base, [typeStyle, lookupStyle(def.style, project)], st), assets);
    const shape = toScreenShape(def.geometry, pt);
    const bbox = shapeBounds(shape, style);
    if (!visible(bbox)) return undefined;
    const labelText = "label" in def ? (def.label === null ? undefined : (def.label ?? def.name)) : def.name;
    const showLabel =
      labelText !== undefined &&
      (style.label.show === "always" || (style.label.show === "hover" && list.some((x) => HOVER_LIKE.has(x))));
    const diag = severity.get(def.id);
    return {
      kind,
      id: def.id,
      name: def.name,
      type: def.type,
      ...(layer !== undefined ? { layer } : {}),
      ...(list.length ? { state: list[list.length - 1]!, states: list } : {}),
      interactive: kind === "object" && (def as MapObject).interactive !== false,
      shape,
      style,
      bbox,
      ...(showLabel ? { label: { text: labelText, at: labelAnchor(shape, style) } } : {}),
      ...(diag ? { diagnostic: diag } : {}),
    };
  };

  const areas =
    o.showAreas === false
      ? []
      : map.areas
          .filter((a) => a.visible !== false)
          .map((a) => item("area", a, theme.area, lookupStyle(areaTypes.get(a.type)?.style, project), undefined))
          .filter((x): x is SceneItem => x !== undefined);

  const shownLayers = o.layers ? new Set(o.layers) : undefined;
  const layerOrder = [...map.layers].sort((a, b) => a.order - b.order || cmp(a.id, b.id));
  const buckets = new Map<string, SceneItem[]>([
    ["", []],
    ...layerOrder.map((l) => [l.id, []] as [string, SceneItem[]]),
  ]);
  for (const obj of map.objects) {
    if (obj.visible === false) continue;
    const type = objectTypes.get(obj.type);
    const layerId = obj.layer ?? type?.defaultLayer;
    const bucket = buckets.get(layerId ?? "") ?? buckets.get("")!;
    const it = item("object", obj, theme.object, lookupStyle(type?.style, project), layerId);
    if (it) bucket.push(it);
  }
  const layerShown = (id: string) =>
    id === "" || (shownLayers ? shownLayers.has(id) : map.layers.find((l) => l.id === id)?.visible !== false);
  const layers = [...buckets]
    .filter(([id, items]) => items.length > 0 && layerShown(id))
    .map(([id, items]) => ({ id, items: drawOrder(items) }));

  return {
    mapId: map.id,
    mapName: map.name,
    viewport,
    camera,
    theme,
    idPrefix: o.idPrefix ?? "atlas",
    regions: o.showBackgrounds === false ? [] : map.regions.map((r) => sceneRegion(r, toScreen, assets)),
    grid: o.grid !== undefined ? gridLines(map, o.grid, camera, viewport, pt) : [],
    areas,
    layers,
    showIds: o.showIds === true,
  };
}

/** Replaces the icon path by its href; a missing icon falls back to the circle marker. */
function withIconHref(style: ResolvedStyle, assets: AssetHrefResolver): ResolvedStyle {
  const icon = style.marker.icon;
  if (icon === undefined) return style;
  const href = assets(icon);
  const { icon: _path, ...marker } = style.marker;
  if (href === undefined)
    return { ...style, marker: { ...marker, shape: marker.shape === "icon" ? "circle" : marker.shape } };
  return { ...style, marker: { ...marker, icon: href } };
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Within a layer: polygons, then lines, then points (stable). */
function drawOrder(items: SceneItem[]): SceneItem[] {
  const rank = { Polygon: 0, LineString: 1, Point: 2 } as const;
  return items
    .map((it, i) => [it, i] as const)
    .sort((a, b) => rank[a[0].shape.type] - rank[b[0].shape.type] || a[1] - b[1])
    .map(([it]) => it);
}

function toScreenShape(g: Geometry, pt: (p: Vec2) => Vec2): ScreenShape {
  switch (g.type) {
    case "Point":
      return { type: "Point", at: pt(g.coordinates) };
    case "LineString":
      return { type: "LineString", points: g.coordinates.map(pt) };
    case "Polygon":
      return { type: "Polygon", rings: g.coordinates.map((r) => r.map(pt)) };
  }
}

function shapeBounds(shape: ScreenShape, style: ResolvedStyle): Rect {
  if (shape.type === "Point") {
    const r = style.marker.size / 2 + style.marker.strokeWidth;
    return { x: shape.at[0] - r, y: shape.at[1] - r, width: 2 * r, height: 2 * r };
  }
  const pts = shape.type === "LineString" ? shape.points : shape.rings.flat();
  return boundsOfPoints(pts) ?? { x: 0, y: 0, width: 0, height: 0 };
}

function labelAnchor(shape: ScreenShape, style: ResolvedStyle): Vec2 {
  const [dx, dy] = style.label.offset;
  if (shape.type === "Point") {
    return [shape.at[0] + dx, shape.at[1] - style.marker.size / 2 - 4 + dy];
  }
  const middle = shape.type === "Polygon" ? ringCentroid(shape.rings[0]!) : pointAlong(shape.points, 0.5);
  return [middle[0] + dx, middle[1] + style.label.size * 0.35 + dy];
}

/** Point at fraction t of a polyline's length. */
function pointAlong(points: readonly Vec2[], t: number): Vec2 {
  let remaining = lineLength(points) * t;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (remaining <= len && len > 0) {
      const f = remaining / len;
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    }
    remaining -= len;
  }
  return points[points.length - 1]!;
}

function sceneRegion(r: Region, toScreen: Affine, assets: (p: string) => string | undefined): SceneRegion {
  const b = r.bounds;
  const outline = (
    [
      [b.x, b.y],
      [b.x + b.width, b.y],
      [b.x + b.width, b.y + b.height],
      [b.x, b.y + b.height],
    ] as Vec2[]
  ).map((p) => applyAffine(toScreen, p));
  const base = { id: r.id, name: r.name, outline };
  const bg = r.background;
  if (!bg) return base;
  let uvToWorld: Affine;
  try {
    uvToWorld = placementToAffine(bg.placement).matrix;
  } catch (e) {
    return { ...base, background: { status: "invalid", asset: bg.asset, reason: (e as Error).message } };
  }
  const href = assets(bg.asset);
  if (href === undefined) {
    return { ...base, background: { status: "missing", asset: bg.asset, reason: "asset not found" } };
  }
  const pixelToUv: Affine = [1 / bg.width, 0, 0, 1 / bg.height, 0, 0];
  return {
    ...base,
    background: {
      status: "ok",
      href,
      width: bg.width,
      height: bg.height,
      transform: multiplyAffine(toScreen, multiplyAffine(uvToWorld, pixelToUv)),
      opacity: bg.opacity ?? 1,
    },
  };
}

function gridLines(
  map: MapDefinition,
  spacing: number,
  camera: Camera,
  vp: Viewport,
  pt: (p: Vec2) => Vec2,
): [Vec2, Vec2][] {
  if (!(spacing > 0 && Number.isFinite(spacing))) {
    throw new AtlasError("ATLAS_ARGUMENT_INVALID", "Grid spacing must be a positive number", {
      details: { grid: spacing },
    });
  }
  const b = map.bounds;
  const visW = vp.width / camera.zoom;
  const visH = vp.height / camera.zoom;
  const x0 = Math.max(b.x, camera.center[0] - visW / 2);
  const x1 = Math.min(b.x + b.width, camera.center[0] + visW / 2);
  const y0 = Math.max(b.y, camera.center[1] - visH / 2);
  const y1 = Math.min(b.y + b.height, camera.center[1] + visH / 2);
  if (x0 > x1 || y0 > y1) return [];
  if ((x1 - x0) / spacing + (y1 - y0) / spacing > MAX_GRID_LINES) return [];
  const lines: [Vec2, Vec2][] = [];
  for (let x = b.x + Math.ceil((x0 - b.x) / spacing) * spacing; x <= x1; x += spacing) {
    lines.push([pt([x, y0]), pt([x, y1])]);
  }
  for (let y = b.y + Math.ceil((y0 - b.y) / spacing) * spacing; y <= y1; y += spacing) {
    lines.push([pt([x0, y]), pt([x1, y])]);
  }
  return lines;
}

function diagnosticSeverity(diagnostics: readonly Diagnostic[], mapId: string): Map<string, "error" | "warning"> {
  const out = new Map<string, "error" | "warning">();
  for (const d of diagnostics) {
    if (d.id === undefined || (d.map !== undefined && d.map !== mapId)) continue;
    if (d.severity === "error") out.set(d.id, "error");
    else if (d.severity === "warning" && !out.has(d.id)) out.set(d.id, "warning");
  }
  return out;
}
