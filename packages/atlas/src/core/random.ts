/**
 * @module core/random
 * Injected randomness (ADR-0010). Atlas never calls `Math.random()`.
 *
 * `createSeededRandom` implements sfc32 (Chris Doty-Humphrey, PractRand)
 * exactly as specified there, including its seeding procedure:
 *   a = 0, b = low 32 bits of the seed, c = high 32 bits, counter = 1,
 *   then 12 outputs are discarded.
 * Output: `next()` = 32-bit output / 2^32, i.e. a multiple of 2^-32 in [0, 1).
 * Only 32-bit integer operations are used, so results are identical on every
 * platform and can be re-implemented in other languages (e.g. GDScript).
 *
 * String seeds are hashed with 32-bit FNV-1a over their UTF-8 bytes.
 * @since 0.1.0
 */

import { AtlasError } from "./errors.js";

/** Any source of uniformly distributed numbers in [0, 1). */
export interface RandomSource {
  next(): number;
}

/** Serializable generator state: four unsigned 32-bit integers [a, b, c, counter]. */
export type RandomState = readonly [number, number, number, number];

export interface SeededRandom extends RandomSource {
  /** Next raw unsigned 32-bit output. Advances the state like `next()`. */
  nextUint32(): number;
  getState(): RandomState;
  setState(state: RandomState): void;
}

const TWO_POW_32 = 4294967296;

export function createSeededRandom(seed: number | string): SeededRandom {
  const [lo, hi] = seedWords(seed);
  let a = 0;
  let b = lo;
  let c = hi;
  let d = 1;

  const nextUint32 = (): number => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return t >>> 0;
  };
  for (let i = 0; i < 12; i++) nextUint32();

  return {
    nextUint32,
    next: () => nextUint32() / TWO_POW_32,
    getState: () => [a >>> 0, b >>> 0, c >>> 0, d >>> 0],
    setState: (state) => {
      if (!Array.isArray(state) || state.length !== 4 || !state.every(isUint32)) {
        throw new AtlasError("ATLAS_ARGUMENT_INVALID", "Random state must be four unsigned 32-bit integers", {
          details: { state },
        });
      }
      [a, b, c, d] = state.map((x) => x | 0) as [number, number, number, number];
    },
  };
}

/** Uniform float in [min, max). */
export function randomFloat(source: RandomSource, min: number, max: number): number {
  if (!(Number.isFinite(min) && Number.isFinite(max) && min <= max)) {
    throw new AtlasError("ATLAS_ARGUMENT_INVALID", "randomFloat needs finite min <= max", { details: { min, max } });
  }
  return min + source.next() * (max - min);
}

/**
 * Integer in [min, max] (both inclusive), using exactly one draw.
 * The bias of `floor(next() * n)` is below n / 2^32 and accepted.
 */
export function randomInt(source: RandomSource, min: number, max: number): number {
  if (!(Number.isSafeInteger(min) && Number.isSafeInteger(max) && min <= max)) {
    throw new AtlasError("ATLAS_ARGUMENT_INVALID", "randomInt needs integers min <= max", { details: { min, max } });
  }
  return min + Math.floor(source.next() * (max - min + 1));
}

/** One element, using exactly one draw. */
export function randomPick<T>(source: RandomSource, items: readonly T[]): T {
  if (items.length === 0) throw new AtlasError("ATLAS_ARGUMENT_INVALID", "randomPick needs a non-empty list");
  return items[randomInt(source, 0, items.length - 1)]!;
}

const isUint32 = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x) && x >= 0 && x < TWO_POW_32;

function seedWords(seed: number | string): [number, number] {
  if (typeof seed === "string") return [fnv1a32(seed), 0];
  if (!(Number.isSafeInteger(seed) && seed >= 0)) {
    throw new AtlasError("ATLAS_ARGUMENT_INVALID", "Seed must be a non-negative safe integer or a string", {
      details: { seed },
      hint: "Use e.g. createSeededRandom(42) or createSeededRandom('world-1').",
    });
  }
  return [seed >>> 0, Math.floor(seed / TWO_POW_32) >>> 0];
}

/** 32-bit FNV-1a over the UTF-8 encoding of `s`. */
export function fnv1a32(s: string): number {
  let h = 0x811c9dc5;
  const byte = (b: number) => {
    h ^= b;
    h = Math.imul(h, 0x01000193);
  };
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (cp < 0x80) byte(cp);
    else if (cp < 0x800) {
      byte(0xc0 | (cp >> 6));
      byte(0x80 | (cp & 63));
    } else if (cp < 0x10000) {
      byte(0xe0 | (cp >> 12));
      byte(0x80 | ((cp >> 6) & 63));
      byte(0x80 | (cp & 63));
    } else {
      byte(0xf0 | (cp >> 18));
      byte(0x80 | ((cp >> 12) & 63));
      byte(0x80 | ((cp >> 6) & 63));
      byte(0x80 | (cp & 63));
    }
  }
  return h >>> 0;
}
