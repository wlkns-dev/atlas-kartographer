/**
 * @module scripts/lib/karibik-assets
 * Placeholder sea charts for examples/karibik, generated from the map data
 * (land areas), as long as the reference image seekarte.png/webp is missing
 * (references/README.md). One SVG per region, drawn in world coordinates
 * (viewBox = region bounds), so the coastlines match the `land` areas
 * exactly. The extension region from operations/inseln-ost.ops.json gets
 * its image too. Pure and deterministic; the Atlas library is injected.
 * Used by scripts/sync-data.mjs (writes) and test/examples.test.ts (checks).
 * @since 0.7.0
 */

const enc = (s) => new TextEncoder().encode(s);
const fmt = (n) => String(Math.round(n * 100) / 100);
const ringPath = (ring) => ring.map(([x, y], i) => `${i ? "L" : "M"}${fmt(x)} ${fmt(y)}`).join(" ") + " Z";

/** Map state after the extension operations (throws if they do not apply). */
export function extendedState(state, operations, lib) {
  const result = lib.applyOperations(state, operations);
  if (!result.ok) throw new Error(`extension operations failed: ${result.error.message}`);
  return result.state;
}

/**
 * @param {{ project: any, maps: any[] }} state
 * @param {any[]} operations extension operations (operations/inseln-ost.ops.json)
 * @param {{ applyOperations: Function, createSeededRandom: Function, pointInPolygon: Function }} lib
 * @returns {Record<string, Uint8Array>}
 */
export function generateKaribikAssets(state, operations, lib) {
  const map = extendedState(state, operations, lib).maps.find((m) => m.id === "karibik");
  const land = map.areas.filter((a) => a.type === "land");
  const coast = land.map((a) => a.geometry.coordinates.map((r) => ringPath(r)).join(" ")).join(" ");
  const out = {};
  for (const region of map.regions) out[region.background.asset] = enc(seaChart(region, land, coast, lib));
  return out;
}

function seaChart(region, land, coast, lib) {
  const { x, y, width, height } = region.bounds;
  const { width: pw, height: ph } = region.background;
  const random = lib.createSeededRandom(`karibik-${region.id}`);
  const onLand = (p) => land.some((a) => lib.pointInPolygon(p, a.geometry));
  const waves = [];
  for (let i = 0; i < Math.round((width * height) / 45); i++) {
    const p = [x + random.next() * width, y + random.next() * height];
    if (onLand(p) || onLand([p[0] + 1.6, p[1]]) || onLand([p[0] + 0.8, p[1] + 1])) continue;
    waves.push(`M${fmt(p[0])} ${fmt(p[1])} q0.4 -0.4 0.8 0 t0.8 0`);
  }
  const grid = [];
  for (let gx = Math.ceil(x / 10) * 10; gx <= x + width; gx += 10) grid.push(`M${gx} ${y} V${y + height}`);
  for (let gy = Math.ceil(y / 10) * 10; gy <= y + height; gy += 10) grid.push(`M${x} ${gy} H${x + width}`);
  const main = region.id === "karibik-main";
  const right = x + width - 2;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${pw}" height="${ph}" viewBox="${x} ${y} ${width} ${height}">`,
    `  <clipPath id="frame"><rect x="${x}" y="${y}" width="${width}" height="${height}"/></clipPath>`,
    `  <g clip-path="url(#frame)">`,
    `  <rect x="${x}" y="${y}" width="${width}" height="${height}" fill="#a9cfd6"/>`,
    `  <path d="${grid.join(" ")}" fill="none" stroke="#8fb8c2" stroke-width="0.12"/>`,
    `  <path d="${waves.join(" ")}" fill="none" stroke="#86b4c0" stroke-width="0.15" stroke-linecap="round"/>`,
    // Strokes before fills: only the outer half of each stroke stays visible, so land cut by the
    // image edge or shared with an adjacent land area shows no coastline there.
    `  <path d="${coast}" fill="none" stroke="#c6e2e2" stroke-width="3" stroke-linejoin="round"/>`,
    `  <path d="${coast}" fill="none" stroke="#dac891" stroke-width="0.8" stroke-linejoin="round"/>`,
    `  <path d="${coast}" fill="#9aa86e"/>`,
    ...(main ? compass(93, 12, 4) : []),
    `  <text x="${right}" y="${main ? 22 : y + 4}" font-family="serif" font-style="italic" font-size="2.6" fill="#3f6a78" text-anchor="end">${region.name}</text>`,
    `  <text x="${right}" y="${main ? 24.6 : y + 6.2}" font-family="sans-serif" font-size="1.3" fill="#3f6a78" text-anchor="end">Platzhalter, aus den Kartendaten erzeugt</text>`,
    `  </g>`,
    `</svg>`,
    "",
  ].join("\n");
}

function compass(cx, cy, r) {
  const star = [];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const len = i % 2 ? r * 0.55 : r;
    const tip = [cx + Math.sin(a) * len, cy - Math.cos(a) * len];
    const l = [cx + Math.sin(a - 0.35) * r * 0.22, cy - Math.cos(a - 0.35) * r * 0.22];
    const rr = [cx + Math.sin(a + 0.35) * r * 0.22, cy - Math.cos(a + 0.35) * r * 0.22];
    star.push(`M${fmt(l[0])} ${fmt(l[1])} L${fmt(tip[0])} ${fmt(tip[1])} L${fmt(rr[0])} ${fmt(rr[1])} Z`);
  }
  return [
    `  <circle cx="${cx}" cy="${cy}" r="${fmt(r * 0.8)}" fill="none" stroke="#3f6a78" stroke-width="0.15"/>`,
    `  <path d="${star.join(" ")}" fill="#3f6a78" fill-opacity="0.85"/>`,
    `  <text x="${cx}" y="${fmt(cy - r - 0.6)}" font-family="serif" font-size="1.8" fill="#3f6a78" text-anchor="middle">N</text>`,
  ];
}
