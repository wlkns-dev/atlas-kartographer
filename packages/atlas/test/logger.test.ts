import { describe, expect, it } from "vitest";
import { childLogger, createLogger, isLogLevel, silentLogger, type Logger } from "atlas-kartographer";

function recorder() {
  const entries: [string, string, unknown][] = [];
  const logger: Logger = {
    debug: (m, c) => entries.push(["debug", m, c]),
    info: (m, c) => entries.push(["info", m, c]),
    warn: (m, c) => entries.push(["warn", m, c]),
    error: (m, c) => entries.push(["error", m, c]),
  };
  return { entries, logger };
}

describe("createLogger", () => {
  it("drops messages below the level", () => {
    const { entries, logger } = recorder();
    const log = createLogger(logger, { level: "warn" });
    log.debug("d");
    log.info("i");
    log.warn("w");
    log.error("e");
    expect(entries.map((e) => e[0])).toEqual(["warn", "error"]);
  });

  it("emits nothing at level silent and for a missing target", () => {
    const { entries, logger } = recorder();
    const log = createLogger(logger, { level: "silent" });
    log.error("e");
    expect(entries).toEqual([]);
    expect(createLogger(null)).toBe(silentLogger);
  });

  it("merges base context with call context (call wins)", () => {
    const { entries, logger } = recorder();
    createLogger(logger, { baseContext: { module: "core", a: 1 } }).info("m", { a: 2 });
    expect(entries[0]).toEqual(["info", "m", { module: "core", a: 2 }]);
  });

  it("never propagates exceptions from the target logger", () => {
    const throwing: Logger = {
      debug: () => {
        throw new Error("x");
      },
      info: () => {
        throw new Error("x");
      },
      warn: () => {
        throw new Error("x");
      },
      error: () => {
        throw new Error("x");
      },
    };
    expect(() => createLogger(throwing).error("e")).not.toThrow();
  });
});

describe("childLogger", () => {
  it("adds context to every entry", () => {
    const { entries, logger } = recorder();
    childLogger(logger, { module: "runtime" }).warn("w", { id: "a" });
    expect(entries[0]).toEqual(["warn", "w", { module: "runtime", id: "a" }]);
  });
});

describe("isLogLevel", () => {
  it("accepts only defined levels", () => {
    expect(isLogLevel("info")).toBe(true);
    expect(isLogLevel("verbose")).toBe(false);
  });
});
