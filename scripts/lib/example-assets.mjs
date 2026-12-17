/**
 * @module scripts/lib/example-assets
 * Generates the images of examples/neutral-archipelago from its map data,
 * so that islands in the pictures match the land areas exactly.
 * Pure and deterministic: the Atlas library is injected (`lib`), the
 * result is a map of project-relative path → Uint8Array. No compression
 * library is used, so the PNG bytes do not depend on the zlib version.
 * Used by scripts/sync-data.mjs (writes) and test/examples.test.ts (checks).
 * @since 0.1.0
 */

const enc = (s) => new TextEncoder().encode(s);
const fmt = (n) => String(Math.round(n * 100) / 100);
const ringPath = (ring, dx, dy) =>
  ring.map(([x, y], i) => `${i ? "L" : "M"}${fmt(x - dx)} ${fmt(y - dy)}`).join(" ") + " Z";

/**
 * @param {{ project: any, maps: any[] }} state
 * @param {{ createSeededRandom: Function, pointInPolygon: Function }} lib
 * @returns {Record<string, Uint8Array>}
 */
export function generateExampleAssets(state, lib) {
  const archipelago = state.maps.find((m) => m.id === "archipelago");
  const town = state.maps.find((m) => m.id === "harbor-town");
  const land = archipelago.areas.filter((a) => a.type === "land");
  const out = {};
  for (const region of archipelago.regions) {
    out[region.background.asset] = enc(seaChart(region, land, lib));
  }
  const townRegion = town.regions.find((r) => r.id === "town");
  out[townRegion.background.asset] = enc(harborPanorama(town, lib));
  out["assets/icons/waypoint.png"] = waypointIcon(32);
  return out;
}

function seaChart(region, land, lib) {
  const { x, y, width, height } = region.bounds;
  const random = lib.createSeededRandom(`sea-${region.id}`);
  const overlaps = (ring) => ring.some(([px, py]) => px >= x && px <= x + width && py >= y && py <= y + height);
  land = land.filter((a) => overlaps(a.geometry.coordinates[0]));
  const onLand = (p) => land.some((a) => lib.pointInPolygon(p, a.geometry));
  const waves = [];
  for (let i = 0; i < 60; i++) {
    const p = [x + random.next() * width, y + random.next() * height];
    if (onLand(p) || onLand([p[0] + 12, p[1]])) continue;
    const [u, v] = [p[0] - x, p[1] - y];
    waves.push(`M${fmt(u)} ${fmt(v)} q3 -3 6 0 t6 0`);
  }
  const islands = land
    .map((a) => a.geometry.coordinates.map((r) => ringPath(r, x, y)).join(" "))
    .map((d) => `  <path d="${d}" fill="#c8b98a" fill-rule="evenodd" stroke="#8c7b4f" stroke-width="2"/>`);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `  <rect width="${width}" height="${height}" fill="#a9d3e8"/>`,
    `  <path d="${waves.join(" ")}" fill="none" stroke="#7fb3cf" stroke-width="1.2"/>`,
    ...islands,
    `  <text x="${width - 12}" y="${height - 12}" font-family="sans-serif" font-size="12" fill="#4d7389" text-anchor="end">${region.name}</text>`,
    `</svg>`,
    "",
  ].join("\n");
}

function harborPanorama(map, lib) {
  const { width, height } = map.bounds;
  const random = lib.createSeededRandom("harbor-town");
  const horizon = Math.round(height * 0.78);
  const houses = [];
  for (let px = 20; px < width - 40;) {
    const w = 40 + Math.floor(random.next() * 50);
    const h = 60 + Math.floor(random.next() * 90);
    const shade = ["#b5835a", "#c99a6b", "#9c6b47", "#d2b48c"][Math.floor(random.next() * 4)];
    houses.push(
      `  <path d="M${px} ${horizon} V${horizon - h} L${px + w / 2} ${horizon - h - 25} L${px + w} ${horizon - h} V${horizon} Z" fill="${shade}" stroke="#5b4636"/>`,
    );
    px += w + 6 + Math.floor(random.next() * 30);
  }
  const marks = map.objects.map((o) => {
    if (o.geometry.type === "Polygon") {
      return `  <path d="${ringPath(o.geometry.coordinates[0], 0, 0)}" fill="#e8d7a8" stroke="#5b4636" stroke-width="2"/>`;
    }
    const [cx, cy] = o.geometry.coordinates;
    return `  <rect x="${cx - 18}" y="${cy - 18}" width="36" height="36" fill="#e8d7a8" stroke="#5b4636" stroke-width="2"/>`;
  });
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `  <rect width="${width}" height="${horizon}" fill="#dcecf5"/>`,
    `  <rect y="${horizon}" width="${width}" height="${height - horizon}" fill="#6fa3c0"/>`,
    ...houses,
    ...marks,
    `</svg>`,
    "",
  ].join("\n");
}

/** A navy diamond with a white ring: size × size RGBA PNG. */
function waypointIcon(size) {
  const c = (size - 1) / 2;
  const raw = new Uint8Array(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      const d = Math.abs(x - c) + Math.abs(y - c); // diamond distance
      const r = Math.hypot(x - c, y - c);
      let px = [0, 0, 0, 0];
      if (d <= c) px = [43, 76, 126, 255];
      if (r >= c * 0.3 && r <= c * 0.45) px = [255, 255, 255, 255];
      raw.set(px, y * (size * 4 + 1) + 1 + x * 4);
    }
  }
  return png(size, size, raw);
}

function png(width, height, raw) {
  const header = new Uint8Array(13);
  const dv = new DataView(header.buffer);
  dv.setUint32(0, width);
  dv.setUint32(4, height);
  header.set([8, 6, 0, 0, 0], 8); // 8 bit, RGBA, deflate, adaptive filters, no interlace
  return concat([
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", zlibStored(raw)),
    chunk("IEND", new Uint8Array(0)),
  ]);
}

function chunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  out.set(enc(type), 4);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** zlib stream with uncompressed ("stored") deflate blocks. */
function zlibStored(data) {
  const parts = [new Uint8Array([0x78, 0x01])];
  for (let i = 0; i < data.length || i === 0; i += 65535) {
    const block = data.subarray(i, i + 65535);
    const last = i + 65535 >= data.length ? 1 : 0;
    const head = new Uint8Array([
      last,
      block.length & 255,
      block.length >> 8,
      ~block.length & 255,
      (~block.length >> 8) & 255,
    ]);
    parts.push(head, block);
  }
  let a = 1;
  let b = 0;
  for (const byte of data) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }
  const adler = new Uint8Array(4);
  new DataView(adler.buffer).setUint32(0, ((b << 16) | a) >>> 0);
  parts.push(adler);
  return concat(parts);
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function concat(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
