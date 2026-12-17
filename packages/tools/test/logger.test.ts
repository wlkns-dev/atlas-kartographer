import { describe, expect, it } from "vitest";
import { createJsonLinesLogger } from "../src/logger.js";

describe("createJsonLinesLogger", () => {
  const fixed = () => new Date("2026-01-02T03:04:05.000Z");

  it("writes one JSON object per line with time, level, message and context", () => {
    const lines: string[] = [];
    const log = createJsonLinesLogger({ stream: { write: (s) => lines.push(s) }, clock: fixed });
    log.info("loaded", { map: "archipelago" });
    expect(lines).toHaveLength(1);
    expect(lines[0]!.endsWith("\n")).toBe(true);
    expect(JSON.parse(lines[0]!)).toEqual({
      time: "2026-01-02T03:04:05.000Z",
      level: "info",
      message: "loaded",
      context: { map: "archipelago" },
    });
  });

  it("defaults to level info", () => {
    const lines: string[] = [];
    const log = createJsonLinesLogger({ stream: { write: (s) => lines.push(s) }, clock: fixed });
    log.debug("hidden");
    expect(lines).toEqual([]);
  });

  it("survives unserializable context", () => {
    const lines: string[] = [];
    const log = createJsonLinesLogger({ stream: { write: (s) => lines.push(s) }, clock: fixed });
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    log.error("cycle", cyclic);
    expect(JSON.parse(lines[0]!)).toMatchObject({ level: "error", message: "unserializable log entry" });
  });
});
