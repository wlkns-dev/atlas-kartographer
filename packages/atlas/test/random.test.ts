import { describe, expect, it } from "vitest";
import {
  createSeededRandom,
  fnv1a32,
  randomFloat,
  randomInt,
  randomPick,
  RANDOM_REFERENCE,
  type RandomSource,
} from "atlas-kartographer";

/*
 * Reference values were computed with an independent Python implementation
 * of PractRand's sfc32 (explicit 32-bit masking, same seeding: a=0, b=lo,
 * c=hi, counter=1, 12 discarded outputs; strings via FNV-1a over UTF-8).
 */
const REFERENCE: [number | string, number[], number[]][] = [
  [0, [1363572419, 145230303, 808754475, 4216505632], [1180554615, 4062336601, 4120024018, 17]],
  [42, [1264412219, 1947509147, 3919439299, 1251167922], [548321549, 108080049, 1472772847, 17]],
  [2 ** 32 + 7, [3404989448, 1745631766, 2856156403, 3234381107], [2602507791, 3877424864, 3169113724, 17]],
  [Number.MAX_SAFE_INTEGER, [3268402823, 2602357022, 3266425223, 182731693], [719992023, 1183096232, 1476272630, 17]],
  ["atlas", [2430474054, 777707440, 3221326146, 1487493159], [4123322208, 3490482965, 240110106, 17]],
  ["Gold & Gischt ⚓", [3290278848, 87881619, 3162102191, 3936015746], [1333770777, 1653772835, 1678404832, 17]],
];

describe("createSeededRandom (sfc32)", () => {
  it.each(REFERENCE)("seed %j matches the independent reference", (seed, outputs, state) => {
    const r = createSeededRandom(seed);
    expect(outputs.map(() => r.nextUint32())).toEqual(outputs);
    expect(r.getState()).toEqual(state);
  });

  it("the built-in self-test reference agrees with this table", () => {
    for (const [seed, outputs] of RANDOM_REFERENCE) {
      expect(REFERENCE.find(([s]) => s === seed)?.[1]).toEqual(outputs);
    }
  });

  it("next() is nextUint32 / 2^32", () => {
    const a = createSeededRandom(5);
    const b = createSeededRandom(5);
    for (let i = 0; i < 100; i++) expect(a.next()).toBe(b.nextUint32() / 2 ** 32);
  });

  it("restores a saved state exactly", () => {
    const r = createSeededRandom("save");
    for (let i = 0; i < 10; i++) r.next();
    const saved = r.getState();
    const seq = Array.from({ length: 20 }, () => r.next());
    r.setState(JSON.parse(JSON.stringify(saved)));
    expect(Array.from({ length: 20 }, () => r.next())).toEqual(seq);
    const other = createSeededRandom(0);
    other.setState(saved);
    expect(other.next()).toBe(seq[0]);
  });

  it("is roughly uniform", () => {
    const r = createSeededRandom(1);
    const buckets = new Array<number>(10).fill(0);
    const n = 100_000;
    for (let i = 0; i < n; i++) buckets[Math.floor(r.next() * 10)]!++;
    for (const b of buckets) expect(Math.abs(b - n / 10)).toBeLessThan(n / 100);
  });

  it("different seeds give different streams; string and number seeds differ", () => {
    expect(createSeededRandom(1).next()).not.toBe(createSeededRandom(2).next());
    expect(createSeededRandom("0").next()).not.toBe(createSeededRandom(0).next());
  });

  it.each([-1, 1.5, Number.NaN, Infinity, 2 ** 53])("rejects seed %s", (seed) => {
    expect(() => createSeededRandom(seed)).toThrowError(expect.objectContaining({ code: "ATLAS_ARGUMENT_INVALID" }));
  });

  it.each([[[1, 2, 3]], [[1, 2, 3, -1]], [[1, 2, 3, 2 ** 32]], [[1, 2, 3, 0.5]], ["nope"]])(
    "rejects invalid state %j",
    (state) => {
      const r = createSeededRandom(0);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect(() => r.setState(state as any)).toThrowError(expect.objectContaining({ code: "ATLAS_ARGUMENT_INVALID" }));
    },
  );
});

describe("fnv1a32", () => {
  it("matches published FNV-1a test vectors", () => {
    expect(fnv1a32("")).toBe(0x811c9dc5);
    expect(fnv1a32("a")).toBe(0xe40c292c);
    expect(fnv1a32("foobar")).toBe(0xbf9cf968);
  });

  it("hashes UTF-8 bytes (2-, 3- and 4-byte sequences)", () => {
    expect(fnv1a32("⚓")).toBe(3872184026);
    // Compare against a byte-level reference using the platform encoder.
    const ref = (s: string) => {
      let h = 0x811c9dc5;
      for (const b of new TextEncoder().encode(s)) h = Math.imul(h ^ b, 0x01000193);
      return h >>> 0;
    };
    for (const s of ["ä", "€", "😀", "Gischt ⚓ 😀 ü"]) expect(fnv1a32(s)).toBe(ref(s));
  });
});

describe("helpers", () => {
  const fixed = (...xs: number[]): RandomSource => {
    let i = 0;
    return { next: () => xs[i++ % xs.length]! };
  };

  it("randomFloat maps [0,1) to [min,max)", () => {
    expect(randomFloat(fixed(0), 2, 4)).toBe(2);
    expect(randomFloat(fixed(0.5), 2, 4)).toBe(3);
    expect(() => randomFloat(fixed(0), 4, 2)).toThrowError(expect.objectContaining({ code: "ATLAS_ARGUMENT_INVALID" }));
  });

  it("randomInt is inclusive and uses one draw", () => {
    expect(randomInt(fixed(0), 1, 6)).toBe(1);
    expect(randomInt(fixed(0.9999999), 1, 6)).toBe(6);
    expect(randomInt(fixed(0.5), 3, 3)).toBe(3);
    expect(() => randomInt(fixed(0), 1.5, 3)).toThrowError(expect.objectContaining({ code: "ATLAS_ARGUMENT_INVALID" }));
    const r = createSeededRandom(3);
    const seen = new Set<number>();
    for (let i = 0; i < 1000; i++) seen.add(randomInt(r, -2, 2));
    expect([...seen].sort((a, b) => a - b)).toEqual([-2, -1, 0, 1, 2]);
  });

  it("randomPick", () => {
    expect(randomPick(fixed(0.7), ["a", "b", "c"])).toBe("c");
    expect(() => randomPick(fixed(0), [])).toThrowError(expect.objectContaining({ code: "ATLAS_ARGUMENT_INVALID" }));
  });
});
