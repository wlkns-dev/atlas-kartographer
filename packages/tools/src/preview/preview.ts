/**
 * @module tools/preview/preview
 * PNG/SVG previews of a map (docs/design/VORSCHAU.md, ADR-0006). The scene
 * is the renderer's `buildScene` output; this module only chooses camera
 * and size, adds the preview overlays (grid labels, diagnostics legend) and
 * rasterizes with resvg (default) or optionally a browser.
 * @since 0.4.0
 */

import { fileURLToPath } from "node:url";
import {
  AtlasError,
  cameraToAffine,
  createAtlas,
  fitCamera,
  invertAffine,
  toDataUri,
  validateProject,
  type Affine,
  type Camera,
  type Diagnostic,
  type ProjectState,
  type RuntimeState,
  type Vec2,
} from "atlas-kartographer";
import {
  buildSceneModel,
  escapeXml,
  fitTargetBounds,
  renderSceneSvg,
  type FitTarget,
  type SceneTheme,
} from "atlas-kartographer/renderer";

export const MAX_PREVIEW_SIZE = 8192;
export const DEFAULT_PREVIEW_SIZE = 1024;

const fontDir = fileURLToPath(new URL("../../fonts/", import.meta.url));
/** Bundled fonts (SIL OFL 1.1): Inter Regular/Bold as sans-serif, JetBrains Mono as monospace. */
export const BUNDLED_FONTS: readonly string[] = [
  `${fontDir}Inter_400Regular.ttf`,
  `${fontDir}Inter_700Bold.ttf`,
  `${fontDir}JetBrainsMono_400Regular.ttf`,
];

export interface PreviewOptions {
  readonly map: string;
  /** Section: whole map (default), region, objects, areas or a world rectangle. */
  readonly view?: FitTarget;
  /** Pixel size. With one side given the other follows the section's aspect ratio. Default: 1024 on the long side. */
  readonly width?: number;
  readonly height?: number;
  /** Screen padding around the section in pixels. Default 16. */
  readonly padding?: number;
  readonly layers?: readonly string[];
  /** Show areas (default false). */
  readonly areas?: boolean;
  /** Show region background images (default true). */
  readonly backgrounds?: boolean;
  /** `true`: automatic step (1-2-5 series, about 100 px), number: fixed world step. */
  readonly grid?: boolean | number;
  readonly ids?: boolean;
  /** `true`: validate the project and outline findings; or pass diagnostics. Numbered markers and a legend are added. */
  readonly diagnostics?: boolean | readonly Diagnostic[];
  /** Overlay to show (dynamic objects, overrides). */
  readonly runtimeState?: RuntimeState;
  readonly states?: Readonly<Record<string, string | readonly string[]>>;
  readonly theme?: SceneTheme;
  /** Default "png". */
  readonly format?: "png" | "svg";
  /** "resvg" (default) or "browser" (needs the optional `playwright` package). */
  readonly renderer?: "resvg" | "browser";
  /** Additional font files (TTF/OTF) for resvg. */
  readonly fonts?: readonly string[];
}

/** Project-relative asset path → bytes (undefined if missing). */
export type AssetBytes = (path: string) => Uint8Array | undefined;

export interface PreviewLegendEntry {
  readonly n: number;
  readonly id: string;
  readonly severity: "error" | "warning";
  readonly codes: readonly string[];
}

export interface PreviewResult {
  readonly map: string;
  readonly width: number;
  readonly height: number;
  readonly camera: Camera;
  /** World → preview pixel and back, as SVG matrices [a, b, c, d, e, f]. */
  readonly projection: { readonly worldToPixel: Affine; readonly pixelToWorld: Affine };
  readonly gridStep?: number;
  readonly svg: string;
  readonly png?: Uint8Array;
  readonly legend: readonly PreviewLegendEntry[];
  readonly warnings: readonly string[];
}

// ---------------------------------------------------------------------------

const invalid = (message: string, details?: Record<string, unknown>) =>
  new AtlasError("ATLAS_ARGUMENT_INVALID", message, details ? { details } : {});

const checkSize = (v: unknown, name: string): number | undefined => {
  if (v === undefined) return undefined;
  if (!(Number.isInteger(v) && (v as number) >= 1 && (v as number) <= MAX_PREVIEW_SIZE)) {
    throw invalid(`${name} must be an integer between 1 and ${MAX_PREVIEW_SIZE}`, { [name]: v });
  }
  return v as number;
};

const clampSize = (n: number) => Math.min(MAX_PREVIEW_SIZE, Math.max(1, Math.round(n)));

/** Picks the pixel size for a world section. */
export function previewSize(
  bounds: { width: number; height: number },
  o: { width?: number; height?: number; padding?: number },
): { width: number; height: number } {
  const width = checkSize(o.width, "width");
  const height = checkSize(o.height, "height");
  const pad = o.padding ?? 16;
  if (width && height) return { width, height };
  const aspect = bounds.width > 0 && bounds.height > 0 ? bounds.height / bounds.width : 1;
  if (width) return { width, height: clampSize((width - 2 * pad) * aspect + 2 * pad) };
  if (height) return { width: clampSize((height - 2 * pad) / aspect + 2 * pad), height };
  const long = DEFAULT_PREVIEW_SIZE;
  return aspect <= 1
    ? { width: long, height: clampSize((long - 2 * pad) * aspect + 2 * pad) }
    : { width: clampSize((long - 2 * pad) / aspect + 2 * pad), height: long };
}

/** Step of the 1-2-5 series so that grid lines are about `targetPx` apart. */
export function niceGridStep(zoom: number, targetPx = 100): number {
  const raw = targetPx / zoom;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * pow;
}

const fmt = (n: number) => String(Math.round(n * 1e6) / 1e6);

function gridLabels(
  step: number,
  toPixel: (p: Vec2) => Vec2,
  toWorld: (p: Vec2) => Vec2,
  w: number,
  h: number,
): string {
  const [x0, y0] = toWorld([0, 0]);
  const [x1, y1] = toWorld([w, h]);
  const out: string[] = [];
  const text = (x: number, y: number, s: string, anchor: string) =>
    `<text x="${fmt(x)}" y="${fmt(y)}" text-anchor="${anchor}" font-family="monospace" font-size="10" fill="#1d3557" stroke="#ffffff" stroke-width="3" paint-order="stroke">${escapeXml(s)}</text>`;
  for (let x = Math.ceil(Math.min(x0, x1) / step) * step; x <= Math.max(x0, x1); x += step) {
    const px = toPixel([x, 0])[0];
    // Near the right edge the label is right-aligned so it stays inside the image.
    out.push(px > w - 40 ? text(px - 2, 11, fmt(x), "end") : text(px + 2, 11, fmt(x), "start"));
  }
  for (let y = Math.ceil(Math.min(y0, y1) / step) * step; y <= Math.max(y0, y1); y += step) {
    const py = toPixel([0, y])[1];
    // Below the x labels; near the top the label goes under the line.
    out.push(text(2, py < 24 ? py + 11 : py - 2, fmt(y), "start"));
  }
  return `<g class="atlas-preview-grid-labels">${out.join("")}</g>`;
}

function legendSvg(
  entries: readonly PreviewLegendEntry[],
  colors: Record<"error" | "warning", string>,
  h: number,
): string {
  if (!entries.length) return "";
  const lines = entries.slice(0, 20).map((e) => `${e.n}  ${e.id}: ${e.codes.join(", ")}`);
  if (entries.length > 20) lines.push(`… ${entries.length - 20} more`);
  const lh = 14;
  const boxH = lines.length * lh + 10;
  const boxW = Math.max(...lines.map((l) => l.length)) * 6.2 + 16;
  const y = Math.max(0, h - boxH - 8);
  const rows = lines
    .map((l, i) => {
      const sev = entries[i]?.severity;
      const fill = sev ? colors[sev] : "#333333";
      return `<text x="16" y="${fmt(y + 17 + i * lh)}" font-family="monospace" font-size="10" fill="${fill}">${escapeXml(l)}</text>`;
    })
    .join("");
  return `<g class="atlas-preview-legend"><rect x="8" y="${fmt(y)}" width="${fmt(boxW)}" height="${fmt(boxH)}" rx="4" fill="#ffffff" fill-opacity="0.9" stroke="#999999"/>${rows}</g>`;
}

function badgesSvg(
  entries: readonly PreviewLegendEntry[],
  boxes: ReadonlyMap<string, { x: number; y: number }>,
  colors: Record<"error" | "warning", string>,
  size: { width: number; height: number },
): string {
  const clamp = (v: number, max: number) => Math.min(Math.max(v, 10), max - 10);
  const out = entries.flatMap((e) => {
    const box = boxes.get(e.id);
    if (!box) return [];
    // Kept inside the image, so objects at the edge still show their number.
    const at = { x: clamp(box.x, size.width), y: clamp(box.y, size.height) };
    const cx = fmt(at.x);
    const cy = fmt(at.y);
    return [
      `<g class="atlas-preview-badge" data-atlas-id="${escapeXml(e.id)}"><circle cx="${cx}" cy="${cy}" r="8" fill="${colors[e.severity]}" stroke="#ffffff" stroke-width="1.5"/>` +
        `<text x="${cx}" y="${fmt(at.y + 3.5)}" text-anchor="middle" font-family="sans-serif" font-size="10" font-weight="700" fill="#ffffff">${e.n}</text></g>`,
    ];
  });
  return out.length ? `<g class="atlas-preview-badges">${out.join("")}</g>` : "";
}

/** Merges the overlay of a runtime state into the definitions. */
function withRuntime(state: ProjectState, runtime: RuntimeState): { state: ProjectState; diagnostics: Diagnostic[] } {
  const atlas = createAtlas();
  const loaded = atlas.loadProject(state.project, state.maps);
  if (loaded.some((d) => d.severity === "error")) {
    throw new AtlasError("ATLAS_VALIDATION_FAILED", "A runtime state needs a project without errors", {
      details: { diagnostics: loaded.filter((d) => d.severity === "error").slice(0, 20) },
    });
  }
  const diagnostics = atlas.runtime.restore(runtime);
  if (diagnostics.some((d) => d.severity === "error")) {
    throw new AtlasError("ATLAS_VALIDATION_FAILED", `Invalid runtime state: ${diagnostics[0]!.message}`, {
      details: { diagnostics },
    });
  }
  return { state: atlas.state(), diagnostics };
}

/**
 * Renders a preview. `assets` provides the bytes of background images and
 * icons; they are embedded as data URIs, so the SVG is self-contained.
 */
export async function renderPreview(
  input: ProjectState,
  options: PreviewOptions,
  assets: AssetBytes = () => undefined,
): Promise<PreviewResult> {
  if (!options || typeof options.map !== "string") throw invalid("Preview options need 'map'");
  const format = options.format ?? "png";
  if (format !== "png" && format !== "svg") throw invalid("format must be 'png' or 'svg'", { format });
  const rendererName = options.renderer ?? "resvg";
  if (rendererName !== "resvg" && rendererName !== "browser") throw invalid("renderer must be 'resvg' or 'browser'");
  const padding = options.padding ?? 16;
  if (!(Number.isFinite(padding) && padding >= 0)) throw invalid("padding must be a non-negative number", { padding });

  const warnings: string[] = [];
  let state = input;
  if (options.runtimeState) {
    const r = withRuntime(input, options.runtimeState);
    state = r.state;
    warnings.push(...r.diagnostics.map((d) => `runtime state: ${d.message}`));
  }
  const map = state.maps.find((m) => m.id === options.map);
  if (!map) {
    throw new AtlasError("ATLAS_MAP_UNKNOWN", `Unknown map '${options.map}'`, {
      details: { map: options.map, known: state.maps.map((m) => m.id) },
    });
  }
  const bounds = fitTargetBounds(map, options.view ?? "map");
  const size = previewSize(bounds, { ...options, padding });
  const camera = fitCamera(bounds, size, { padding });
  const worldToPixel = cameraToAffine(camera, size);
  const pixelToWorld = invertAffine(worldToPixel);
  const toPixel = (p: Vec2): Vec2 => [
    worldToPixel[0] * p[0] + worldToPixel[4],
    worldToPixel[3] * p[1] + worldToPixel[5],
  ];
  const toWorld = (p: Vec2): Vec2 => [
    pixelToWorld[0] * p[0] + pixelToWorld[4],
    pixelToWorld[3] * p[1] + pixelToWorld[5],
  ];

  const gridStep =
    options.grid === true ? niceGridStep(camera.zoom) : typeof options.grid === "number" ? options.grid : undefined;
  if (gridStep !== undefined && !(Number.isFinite(gridStep) && gridStep > 0))
    throw invalid("grid step must be positive");

  const diagnostics =
    options.diagnostics === true
      ? validateProject(state)
      : Array.isArray(options.diagnostics)
        ? (options.diagnostics as readonly Diagnostic[])
        : [];

  const missing = new Set<string>();
  const assetHref = (path: string): string | undefined => {
    if (rendererName === "resvg" && /\.webp$/i.test(path)) {
      warnings.push(`'${path}': WebP is not rendered by the resvg preview; use PNG or JPEG, or renderer "browser"`);
      return undefined;
    }
    const bytes = assets(path);
    if (!bytes) {
      missing.add(path);
      return undefined;
    }
    return toDataUri(path, bytes);
  };

  const model = buildSceneModel({
    state,
    map: map.id,
    viewport: size,
    camera,
    ...(options.theme ? { theme: options.theme } : {}),
    options: {
      ...(options.layers ? { layers: options.layers } : {}),
      showAreas: options.areas === true,
      showBackgrounds: options.backgrounds !== false,
      ...(gridStep !== undefined ? { grid: gridStep } : {}),
      showIds: options.ids === true,
      ...(options.states ? { states: options.states } : {}),
      diagnostics,
      assets: assetHref,
      idPrefix: "atlas-preview",
    },
  });
  for (const p of [...missing].sort()) warnings.push(`asset '${p}' is missing`);

  // Numbered diagnostics: one entry per flagged item visible in the scene, in id order.
  const items = [...model.areas, ...model.layers.flatMap((l) => l.items)].filter((it) => it.diagnostic);
  const codes = new Map<string, Set<string>>();
  for (const d of diagnostics) {
    if (d.id === undefined || (d.map !== undefined && d.map !== map.id)) continue;
    if (!codes.has(d.id)) codes.set(d.id, new Set());
    codes.get(d.id)!.add(d.code);
  }
  const legend: PreviewLegendEntry[] = items
    .map((it) => ({ id: it.id, severity: it.diagnostic!, codes: [...(codes.get(it.id) ?? [])].sort() }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((e, i) => ({ n: i + 1, ...e }));
  const anchors = new Map(items.map((it) => [it.id, { x: it.bbox.x + it.bbox.width, y: it.bbox.y }]));
  const hidden = [...codes.keys()].filter((id) => !anchors.has(id)).sort();
  if (hidden.length) warnings.push(`findings outside the view (not numbered): ${hidden.join(", ")}`);

  let svg = renderSceneSvg(model);
  const overlay =
    (gridStep !== undefined ? gridLabels(gridStep, toPixel, toWorld, size.width, size.height) : "") +
    badgesSvg(legend, anchors, model.theme.diagnostics, size) +
    legendSvg(legend, model.theme.diagnostics, size.height);
  if (overlay) svg = svg.replace(/<\/svg>\s*$/, `${overlay}</svg>\n`);

  const result = {
    map: map.id,
    width: size.width,
    height: size.height,
    camera,
    projection: { worldToPixel, pixelToWorld },
    ...(gridStep !== undefined ? { gridStep } : {}),
    svg,
    legend,
    warnings,
  };
  if (format === "svg") return result;
  const png =
    rendererName === "resvg"
      ? await rasterizeResvg(svg, options.fonts ?? [])
      : await rasterizeBrowser(svg, size.width, size.height);
  return { ...result, png };
}

/** Rasterizes an SVG with resvg and the bundled fonts (no system fonts: deterministic). */
export async function rasterizeResvg(svg: string, extraFonts: readonly string[] = []): Promise<Uint8Array> {
  const { Resvg } = await import("@resvg/resvg-js");
  const r = new Resvg(svg, {
    font: {
      fontFiles: [...BUNDLED_FONTS, ...extraFonts],
      loadSystemFonts: false,
      defaultFontFamily: "Inter",
      sansSerifFamily: "Inter",
      serifFamily: "Inter",
      monospaceFamily: "JetBrains Mono",
    },
    fitTo: { mode: "original" },
  });
  return new Uint8Array(r.render().asPng());
}

interface BrowserLike {
  newPage(o: { viewport: { width: number; height: number } }): Promise<{
    setContent(html: string): Promise<void>;
    screenshot(o: { type: "png"; omitBackground?: boolean }): Promise<Uint8Array>;
  }>;
  close(): Promise<void>;
}

/** Rasterizes with Chromium via the optional `playwright` package (ATLAS_ARGUMENT_INVALID if it is missing). */
export async function rasterizeBrowser(svg: string, width: number, height: number): Promise<Uint8Array> {
  let chromium: { launch(): Promise<BrowserLike> };
  try {
    ({ chromium } = (await import("playwright" as string)) as { chromium: typeof chromium });
  } catch {
    throw new AtlasError("ATLAS_ARGUMENT_INVALID", "renderer 'browser' needs the optional package 'playwright'", {
      hint: "Install playwright and a Chromium build, or use renderer 'resvg'.",
    });
  }
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width, height } });
    await page.setContent(`<!DOCTYPE html><html><body style="margin:0">${svg}</body></html>`);
    return new Uint8Array(await page.screenshot({ type: "png", omitBackground: true }));
  } finally {
    await browser.close();
  }
}
