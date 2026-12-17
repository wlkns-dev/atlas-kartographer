/**
 * @module tools/project/images
 * Identifies image files by their content (not only the extension), reads
 * pixel dimensions and checks SVG files for active content. No decoding,
 * no dependencies.
 * @since 0.4.0
 */

export type ImageFormat = "png" | "jpeg" | "webp" | "svg";

export interface ImageInfo {
  readonly format: ImageFormat;
  /** Pixel size; for SVG from width/height or the viewBox, if present. */
  readonly width?: number;
  readonly height?: number;
}

export interface SvgFindings {
  /** Scripts, event handlers, `javascript:` URLs, `<foreignObject>`: rejected on import. */
  readonly active: string[];
  /** References to external resources: allowed (browsers ignore them in `<image>`), but reported. */
  readonly external: string[];
}

const u16be = (b: Uint8Array, i: number) => (b[i]! << 8) | b[i + 1]!;
const u32be = (b: Uint8Array, i: number) => ((b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!) >>> 0;
const u16le = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8);
const u24le = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16);
const ascii = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Content-based identification; undefined if the bytes are none of the supported formats. */
export function identifyImage(bytes: Uint8Array): ImageInfo | undefined {
  if (bytes.length >= 24 && PNG_SIGNATURE.every((v, i) => bytes[i] === v) && ascii(bytes, 12, 4) === "IHDR") {
    return { format: "png", width: u32be(bytes, 16), height: u32be(bytes, 20) };
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return jpeg(bytes);
  if (bytes.length >= 16 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return webp(bytes);
  const svg = svgInfo(bytes);
  return svg;
}

function jpeg(b: Uint8Array): ImageInfo {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = b[i + 1]!;
    // SOF0..SOF15 except DHT (C4), JPG (C8), DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { format: "jpeg", height: u16be(b, i + 5), width: u16be(b, i + 7) };
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0xff) {
      i += marker === 0xff ? 1 : 2;
      continue;
    }
    i += 2 + u16be(b, i + 2);
  }
  return { format: "jpeg" };
}

function webp(b: Uint8Array): ImageInfo {
  const chunk = ascii(b, 12, 4);
  if (chunk === "VP8X" && b.length >= 30) return { format: "webp", width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
  if (chunk === "VP8L" && b.length >= 25) {
    const bits = b[21]! | (b[22]! << 8) | (b[23]! << 16) | (b[24]! << 24);
    return { format: "webp", width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (chunk === "VP8 " && b.length >= 30) {
    return { format: "webp", width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
  }
  return { format: "webp" };
}

const decodeText = (bytes: Uint8Array): string | undefined => {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
};

const svgRoot = (text: string): string | undefined => /<svg\b[^>]*>/i.exec(text)?.[0];

function svgInfo(bytes: Uint8Array): ImageInfo | undefined {
  const text = decodeText(bytes);
  if (text === undefined) return undefined;
  const head = text.replace(/^\uFEFF/, "").trimStart();
  if (!/^(<\?xml[\s\S]*?\?>\s*)?(<!--[\s\S]*?-->\s*|<!DOCTYPE[^>]*>\s*)*<svg\b/i.test(head)) return undefined;
  const root = svgRoot(head)!;
  const num = (name: string) => {
    const m = new RegExp(`\\s${name}\\s*=\\s*["']\\s*([0-9.]+)\\s*(px)?\\s*["']`, "i").exec(root);
    return m ? Number(m[1]) : undefined;
  };
  let width = num("width");
  let height = num("height");
  const vb = /\sviewBox\s*=\s*["']\s*[-0-9.]+[\s,]+[-0-9.]+[\s,]+([0-9.]+)[\s,]+([0-9.]+)\s*["']/i.exec(root);
  if ((width === undefined || height === undefined) && vb) {
    width ??= Number(vb[1]);
    height ??= Number(vb[2]);
  }
  return {
    format: "svg",
    ...(width !== undefined && Number.isFinite(width) ? { width } : {}),
    ...(height !== undefined && Number.isFinite(height) ? { height } : {}),
  };
}

/** Scans SVG text for active content and external references. */
export function inspectSvg(text: string): SvgFindings {
  const active = new Set<string>();
  const external = new Set<string>();
  if (/<script\b/i.test(text)) active.add("<script>");
  if (/<foreignObject\b/i.test(text)) active.add("<foreignObject>");
  for (const m of text.matchAll(/\s(on[a-z]+)\s*=/gi)) active.add(`${m[1]!.toLowerCase()} attribute`);
  if (/javascript\s*:/i.test(text)) active.add("javascript: URL");
  for (const m of text.matchAll(/(?:href|src)\s*=\s*["']\s*([^"'#\s][^"']*)["']/gi)) {
    const url = m[1]!;
    if (!/^data:/i.test(url)) external.add(url);
  }
  for (const m of text.matchAll(/url\(\s*["']?([^"')#\s][^"')]*)["']?\s*\)/gi)) {
    if (!/^data:/i.test(m[1]!)) external.add(m[1]!);
  }
  for (const m of text.matchAll(/@import\s+(?:url\()?\s*["']?([^"');\s]+)/gi)) external.add(m[1]!);
  return { active: [...active].sort(), external: [...external].sort() };
}
