/**
 * @module renderer/scene/svg
 * Writes a scene model as a standalone SVG document. Presentation uses SVG
 * attributes only (no CSS rules), so a rasterizer shows the same picture as
 * a browser (ADR-0005). Output is deterministic: same input, same bytes.
 * @since 0.1.0
 */

import type { Affine } from "../../core/geometry/affine.js";
import type { Vec2 } from "../../core/geometry/vec.js";
import type { SceneItem, SceneModel, SceneRegion, ScreenShape } from "./model.js";
import type { ResolvedStyle } from "./style.js";

/** Number with at most 2 decimals, no "-0". */
export const num = (n: number): string => {
  const r = Math.round(n * 100) / 100;
  return String(r === 0 ? 0 : r);
};

export const escapeXml = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);

type Attrs = Record<string, string | number | undefined>;
const attrs = (a: Attrs): string =>
  Object.entries(a)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => ` ${k}="${typeof v === "number" ? num(v) : escapeXml(v!)}"`)
    .join("");
const el = (name: string, a: Attrs, children?: string): string =>
  children === undefined ? `<${name}${attrs(a)}/>` : `<${name}${attrs(a)}>${children}</${name}>`;

const pathOfPoints = (pts: readonly Vec2[], close: boolean): string =>
  pts.map((p, i) => `${i ? "L" : "M"}${num(p[0])} ${num(p[1])}`).join(" ") + (close ? " Z" : "");
const matrix = (m: Affine): string => `matrix(${m.map(num).join(" ")})`;
const cssClass = (s: string): string => s.replace(/[^A-Za-z0-9_-]/g, "_");

export function renderSceneSvg(model: SceneModel): string {
  const { width, height } = model.viewport;
  const t = model.theme;
  const id = (kind: string, x: string) => `${model.idPrefix}-${kind}-${x}`;
  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg"${attrs({
      width,
      height,
      viewBox: `0 0 ${num(width)} ${num(height)}`,
      role: "img",
      "aria-label": model.mapName,
      "data-atlas-map": model.mapId,
      "data-atlas-camera": `${num(model.camera.center[0])} ${num(model.camera.center[1])} ${model.camera.zoom}`,
    })}>`,
  );
  out.push(el("rect", { class: "atlas-background", width, height, fill: t.background }));

  if (model.regions.length) {
    out.push(
      group(
        "atlas-regions",
        model.regions.map((r) => region(r, model, id)),
      ),
    );
  }
  if (model.grid.length) {
    const d = model.grid.map(([a, b]) => `M${num(a[0])} ${num(a[1])} L${num(b[0])} ${num(b[1])}`).join(" ");
    out.push(
      group("atlas-grid", [
        el("path", {
          d,
          fill: "none",
          stroke: t.grid.stroke,
          "stroke-width": t.grid.width,
          "stroke-opacity": t.grid.opacity,
        }),
      ]),
    );
  }
  if (model.areas.length)
    out.push(
      group(
        "atlas-areas",
        model.areas.map((a) => item(a, id)),
      ),
    );
  if (model.layers.length) {
    out.push(
      group(
        "atlas-objects",
        model.layers.map((l) =>
          el(
            "g",
            { class: "atlas-layer", "data-atlas-layer": l.id || undefined },
            l.items.map((it) => item(it, id)).join(""),
          ),
        ),
      ),
    );
  }
  const all = [...model.areas, ...model.layers.flatMap((l) => l.items)];
  const flagged = all.filter((it) => it.diagnostic);
  if (flagged.length)
    out.push(
      group(
        "atlas-diagnostics",
        flagged.map((it) => diagnosticOutline(it, model)),
      ),
    );
  const labelled = all.filter((it) => it.label);
  if (labelled.length) out.push(group("atlas-labels", labelled.map(label)));
  if (model.showIds)
    out.push(
      group(
        "atlas-debug",
        all.map((it) => debugId(it, model)),
      ),
    );
  out.push("</svg>");
  return out.join("\n") + "\n";
}

const group = (cls: string, children: readonly string[]): string => `<g class="${cls}">\n${children.join("\n")}\n</g>`;

function region(r: SceneRegion, model: SceneModel, id: (k: string, x: string) => string): string {
  const base = { id: id("r", r.id), class: "atlas-region", "data-atlas-kind": "region", "data-atlas-id": r.id };
  const bg = r.background;
  if (!bg) return el("g", base, "");
  if (bg.status === "ok") {
    return el(
      "g",
      base,
      el("image", {
        href: bg.href,
        width: bg.width,
        height: bg.height,
        transform: matrix(bg.transform),
        opacity: bg.opacity === 1 ? undefined : bg.opacity,
        preserveAspectRatio: "none",
      }),
    );
  }
  const m = model.theme.missingAsset;
  // Put the notice into the visible part of the region.
  const x = Math.max(Math.min(...r.outline.map((p) => p[0])), 0);
  const y = Math.max(Math.min(...r.outline.map((p) => p[1])), 0);
  return el(
    "g",
    { ...base, "data-atlas-missing": bg.asset },
    el("path", {
      d: pathOfPoints(r.outline, true),
      fill: m.fill,
      stroke: m.stroke,
      "stroke-width": 1.5,
      "stroke-dasharray": "6 4",
    }) +
      el(
        "text",
        { x: x + 8, y: y + 18, fill: m.text, "font-family": "sans-serif", "font-size": 12 },
        escapeXml(`${bg.status === "missing" ? "Missing asset" : "Invalid placement"}: ${bg.asset}`),
      ),
  );
}

function item(it: SceneItem, id: (k: string, x: string) => string): string {
  const a: Attrs = {
    id: id(it.kind === "object" ? "o" : "a", it.id),
    class: [
      `atlas-${it.kind}`,
      `atlas-type-${cssClass(it.type)}`,
      ...(it.states ?? []).map((s) => `atlas-state-${cssClass(s)}`),
    ]
      .filter(Boolean)
      .join(" "),
    "data-atlas-kind": it.kind,
    "data-atlas-id": it.id,
    "data-atlas-type": it.type,
    "data-atlas-state": it.states?.join(" "),
    role: it.interactive ? "button" : undefined,
    "aria-label": it.interactive ? it.name : undefined,
  };
  return el("g", a, shapeElement(it.shape, it.style));
}

function strokeAttrs(s: ResolvedStyle): Attrs {
  return {
    stroke: s.line.stroke,
    "stroke-width": s.line.width,
    "stroke-opacity": s.line.opacity === 1 ? undefined : s.line.opacity,
    "stroke-dasharray": s.line.dash?.length ? s.line.dash.map(num).join(" ") : undefined,
    "stroke-linecap": s.line.cap,
    "stroke-linejoin": s.line.join,
  };
}

function shapeElement(shape: ScreenShape, s: ResolvedStyle): string {
  switch (shape.type) {
    case "LineString":
      return el("path", { d: pathOfPoints(shape.points, false), fill: "none", ...strokeAttrs(s) });
    case "Polygon":
      return el("path", {
        d: shape.rings.map((r) => pathOfPoints(r, true)).join(" "),
        "fill-rule": "evenodd",
        fill: s.fill.color,
        "fill-opacity": s.fill.opacity,
        ...strokeAttrs(s),
      });
    case "Point":
      return marker(shape.at, s);
  }
}

function marker([x, y]: Vec2, s: ResolvedStyle): string {
  const m = s.marker;
  const r = m.size / 2;
  const paint: Attrs = {
    fill: m.fill,
    stroke: m.stroke,
    "stroke-width": m.strokeWidth,
    opacity: m.opacity === 1 ? undefined : m.opacity,
  };
  switch (m.shape) {
    case "icon":
      if (m.icon !== undefined) {
        return el("image", {
          href: m.icon,
          x: x - r,
          y: y - r,
          width: m.size,
          height: m.size,
          opacity: paint.opacity,
          preserveAspectRatio: "xMidYMid meet",
        });
      }
      return el("circle", { cx: x, cy: y, r, ...paint });
    case "square":
      return el("rect", { x: x - r, y: y - r, width: m.size, height: m.size, ...paint });
    case "diamond":
      return el("path", {
        d: `M${num(x)} ${num(y - r)} L${num(x + r)} ${num(y)} L${num(x)} ${num(y + r)} L${num(x - r)} ${num(y)} Z`,
        ...paint,
      });
    case "pin": {
      // Teardrop whose tip is the point; head of diameter `size` above it.
      const cy = y - m.size;
      return el("path", {
        d: `M${num(x)} ${num(y)} L${num(x - r * 0.8)} ${num(cy + r * 0.6)} A${num(r)} ${num(r)} 0 1 1 ${num(x + r * 0.8)} ${num(cy + r * 0.6)} Z`,
        ...paint,
      });
    }
    case "circle":
      return el("circle", { cx: x, cy: y, r, ...paint });
  }
}

function label(it: SceneItem): string {
  const l = it.style.label;
  const [x, y] = it.label!.at;
  const text = escapeXml(it.label!.text);
  const base: Attrs = {
    x,
    y,
    "text-anchor": "middle",
    "font-family": l.font,
    "font-size": l.size,
    "font-weight": typeof l.weight === "number" ? String(l.weight) : l.weight,
  };
  const halo =
    l.halo !== undefined
      ? el("text", { ...base, fill: "none", stroke: l.halo, "stroke-width": 3, "stroke-linejoin": "round" }, text)
      : "";
  return el(
    "g",
    { class: "atlas-label", "data-atlas-label-for": it.id },
    halo + el("text", { ...base, fill: l.color }, text),
  );
}

function diagnosticOutline(it: SceneItem, model: SceneModel): string {
  const color = model.theme.diagnostics[it.diagnostic!];
  const paint: Attrs = { fill: "none", stroke: color, "stroke-width": 2, "stroke-dasharray": "4 3" };
  const a = { class: `atlas-diagnostic atlas-diagnostic-${it.diagnostic}`, "data-atlas-id": it.id };
  const s = it.shape;
  if (s.type === "Point") {
    return el("g", a, el("circle", { cx: s.at[0], cy: s.at[1], r: it.style.marker.size / 2 + 5, ...paint }));
  }
  const d =
    s.type === "LineString" ? pathOfPoints(s.points, false) : s.rings.map((r) => pathOfPoints(r, true)).join(" ");
  return el("g", a, el("path", { d, ...paint }));
}

function debugId(it: SceneItem, model: SceneModel): string {
  const t = model.theme.debug;
  const b = it.bbox;
  return el(
    "text",
    {
      x: b.x + b.width / 2,
      y: b.y + b.height + t.size + 2,
      "text-anchor": "middle",
      fill: t.color,
      "font-family": t.font,
      "font-size": t.size,
    },
    escapeXml(it.id),
  );
}
