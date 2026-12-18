/**
 * @module scripts/lib/karibik-assets
 * Placeholder images for examples/karibik, generated from the map data, as
 * long as the reference images (seekarte.png/webp, port-royal.webp) are
 * missing (references/README.md): sea charts from the land areas, the town
 * panorama of Port Royal from its buildings and areas (ATLAS-022). One SVG per region, drawn in world coordinates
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
  const town = state.maps.find((m) => m.id === "stadt-port-royal");
  if (town) out[town.regions[0].background.asset] = enc(townPanorama(town, lib));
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

/** Town panorama in world coordinates (viewBox = map bounds); each building is drawn at its object. */
function townPanorama(map, lib) {
  const { width: w, height: h } = map.bounds;
  const random = lib.createSeededRandom(`karibik-${map.id}`);
  const area = (type) =>
    map.areas.filter((a) => a.type === type).map((a) => a.geometry.coordinates.map(ringPath).join(" "));
  const pick = (list) => list[Math.floor(random.next() * list.length)];
  const back = [];
  for (let row = 0; row < 3; row++) {
    for (let x = -20 + row * 25; x < w;) {
      const bw = 44 + Math.floor(random.next() * 40);
      const bh = 34 + Math.floor(random.next() * 40) - row * 6;
      const base = 160 + row * 30;
      const wall = pick(["#e7c48f", "#d9a36a", "#f1dcae", "#9fc1b4", "#e2b479"]);
      back.push(
        `<path d="M${x} ${base}V${base - bh}h${bw}V${base}Z" fill="${wall}" stroke="#6b4a36" stroke-width="1"/>`,
        `<path d="M${x - 4} ${base - bh}L${x + bw / 2} ${base - bh - 18}L${x + bw + 4} ${base - bh}Z" fill="#9a4630"/>`,
        `<path d="M${x + 10} ${base - bh + 12}h8v10h-8zM${x + bw - 18} ${base - bh + 12}h8v10h-8z" fill="#3c5a5e"/>`,
      );
      x += bw + 8 + Math.floor(random.next() * 22);
    }
  }
  const waves = [];
  for (let i = 0; i < 70; i++) {
    const x = random.next() * w;
    const y = 285 + random.next() * 70;
    waves.push(`M${fmt(x)} ${fmt(y)}h${fmt(12 + random.next() * 26)}`);
  }
  const at = (o) => o.geometry.coordinates;
  const draw = {
    kai: (o) => {
      const d = ringPath(o.geometry.coordinates[0]);
      const [[x0, y0], [x1]] = o.geometry.coordinates[0];
      const posts = [];
      for (let x = x0 + 15; x < x1; x += 45) posts.push(`M${x} ${y0 + 4}v24`);
      return `<path d="${d}" fill="#8b6239" stroke="#4e3420" stroke-width="2"/><path d="${posts.join(" ")}" stroke="#4e3420" stroke-width="5"/>`;
    },
    markt: (o) => {
      const [[x0], [x1], [, y2]] = o.geometry.coordinates[0];
      const stalls = [];
      for (let x = x0 + 6, i = 0; x + 30 <= x1; x += 38, i++) {
        const c = ["#c0392b", "#2e86c1", "#d4ac0d", "#27ae60"][i % 4];
        stalls.push(
          `<path d="M${x} ${y2 - 2}v-18h30v18" fill="#c9a46b" stroke="#6b4a36"/><path d="M${x - 3} ${y2 - 20}l6 -10h24l6 10z" fill="${c}"/>`,
        );
      }
      return `<path d="${ringPath(o.geometry.coordinates[0])}" fill="#d8c29a"/>${stalls.join("")}`;
    },
    taverne: (o) => {
      const [x, y] = at(o);
      return `<path d="M${x - 30} ${y + 12}v-40h60v40z" fill="#c98b4f" stroke="#5b3a23" stroke-width="2"/><path d="M${x - 36} ${y - 28}L${x} ${y - 50}L${x + 36} ${y - 28}z" fill="#7b2d26"/><path d="M${x + 30} ${y - 16}h14v12h-14z" fill="#e8c35a" stroke="#5b3a23"/><path d="M${x - 8} ${y + 12}v-18h16v18" fill="#4a2b1a"/>`;
    },
    werft: (o) => {
      const [x, y] = at(o);
      return `<path d="M${x - 70} ${y + 20}L${x + 60} ${y + 34}" stroke="#5b3a23" stroke-width="6"/><path d="M${x - 50} ${y + 4}Q${x} ${y + 30} ${x + 50} ${y + 4}L${x + 40} ${y - 6}H${x - 44}Z" fill="#6e4a2c" stroke="#3b2616" stroke-width="2"/><path d="M${x - 20} ${y - 6}V${y - 44}M${x + 60} ${y + 30}V${y - 60}H${x + 20}" fill="none" stroke="#3b2616" stroke-width="4"/>`;
    },
    bank: (o) => {
      const [x, y] = at(o);
      return `<path d="M${x - 34} ${y + 14}v-34h68v34z" fill="#efe6d2" stroke="#7a6a52" stroke-width="2"/><path d="M${x - 40} ${y - 20}L${x} ${y - 40}L${x + 40} ${y - 20}z" fill="#bfb39a" stroke="#7a6a52"/><path d="M${x - 24} ${y + 14}v-30M${x - 8} ${y + 14}v-30M${x + 8} ${y + 14}v-30M${x + 24} ${y + 14}v-30" stroke="#a89c84" stroke-width="5"/>`;
    },
    lagerhaus: (o) => {
      const [x, y] = at(o);
      return `<path d="M${x - 55} ${y + 14}v-38h110v38z" fill="#a8744a" stroke="#4e3420" stroke-width="2"/><path d="M${x - 60} ${y - 24}L${x} ${y - 46}L${x + 60} ${y - 24}z" fill="#6d4a2e"/><path d="M${x - 14} ${y + 14}v-26h28v26" fill="#4e3420"/><path d="M${x - 45} ${y - 14}h18v10h-18zM${x + 27} ${y - 14}h18v10h-18z" fill="#e3c27a"/>`;
    },
    kirche: (o) => {
      const [x, y] = at(o);
      return `<path d="M${x - 40} ${y + 30}v-36h80v36z" fill="#f2ead8" stroke="#7a6a52" stroke-width="2"/><path d="M${x - 46} ${y - 6}L${x} ${y - 28}L${x + 46} ${y - 6}z" fill="#9a4630"/><path d="M${x + 14} ${y + 30}V${y - 50}h22V${y + 30}z" fill="#f2ead8" stroke="#7a6a52" stroke-width="2"/><path d="M${x + 10} ${y - 50}L${x + 25} ${y - 78}L${x + 40} ${y - 50}z" fill="#9a4630"/><path d="M${x + 25} ${y - 78}v-12M${x + 20} ${y - 85}h10" stroke="#4e3420" stroke-width="2"/><path d="M${x - 6} ${y + 30}v-16a6 6 0 0 1 12 0v16" fill="#4e3420"/>`;
    },
    stadttor: (o) => {
      const [x, y] = at(o);
      return `<path d="M${x - 50} ${y + 30}V${y - 30}h100V${y + 30}H${x + 16}V${y}a16 16 0 0 0 -32 0V${y + 30}z" fill="#b9a27e" stroke="#5c4a33" stroke-width="2"/><path d="M${x - 56} ${y - 30}h112v-10h-112z" fill="#8f7a58"/><path d="M${x - 50} ${y - 40}v-8h12v8m10 0v-8h12v8m10 0v-8h12v8m10 0v-8h12v8m10 0v-8h12v8" fill="#8f7a58"/>`;
    },
  };
  const buildings = map.objects.map((o) => draw[o.type]?.(o) ?? "").filter(Boolean);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    `  <defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#6fb3c4"/><stop offset="1" stop-color="#f6d9a4"/></linearGradient>`,
    `  <linearGradient id="sea" x2="0" y2="1"><stop stop-color="#3f9ea3"/><stop offset="1" stop-color="#145566"/></linearGradient></defs>`,
    `  <clipPath id="frame"><rect width="${w}" height="${h}"/></clipPath>`,
    `  <g clip-path="url(#frame)">`,
    `  <rect width="${w}" height="${h}" fill="url(#sky)"/>`,
    `  <circle cx="1010" cy="70" r="38" fill="#fff0c4"/>`,
    `  <path d="M0 150L140 96 260 118 380 70 520 112 700 60 860 110 1000 84 1200 120V260H0Z" fill="#5f8a6e" opacity="0.75"/>`,
    `  <path d="M0 170Q200 140 420 160T840 150T1200 140V260H0Z" fill="#3f6e55"/>`,
    `  ${back.join("")}`,
    ...area("street").map((d) => `  <path d="${d}" fill="#c9a46b"/>`),
    ...area("water").map((d) => `  <path d="${d}" fill="url(#sea)"/>`),
    `  <path d="${waves.join(" ")}" stroke="#bfe3e0" stroke-width="2" opacity="0.5"/>`,
    ...buildings.map((b) => `  ${b}`),
    `  <text x="${w - 12}" y="${h - 10}" font-family="sans-serif" font-size="12" fill="#e8f4f2" text-anchor="end">${map.name} – Platzhalter, aus den Kartendaten erzeugt</text>`,
    `  </g>`,
    `</svg>`,
    "",
  ].join("\n");
}
