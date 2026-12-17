import { describe, expect, it } from "vitest";
import { mergeSelfTestReports, runSelfTest, selfTest } from "atlas-kartographer";

describe("selfTest", () => {
  it("passes for every module", () => {
    const report = selfTest();
    expect(report.checks.filter((c) => !c.ok)).toEqual([]);
    expect(report.ok).toBe(true);
    expect(new Set(report.checks.map((c) => c.module))).toEqual(
      new Set(["random", "geometry", "coords", "model", "runtime", "ops"]),
    );
  });

  it("is deterministic", () => {
    expect(selfTest()).toEqual(selfTest());
  });
});

describe("runSelfTest", () => {
  it("reports false, messages and exceptions as failures", () => {
    const r = runSelfTest("demo", {
      passes: () => true,
      passesVoid: () => undefined,
      returnsFalse: () => false,
      returnsMessage: () => "broken",
      throws: () => {
        throw new Error("boom");
      },
    });
    expect(r.ok).toBe(false);
    expect(r.checks.map((c) => [c.name, c.ok, c.message])).toEqual([
      ["passes", true, undefined],
      ["passesVoid", true, undefined],
      ["returnsFalse", false, "check returned false"],
      ["returnsMessage", false, "broken"],
      ["throws", false, "ATLAS_INTERNAL: boom"],
    ]);
  });

  it("merges reports", () => {
    const good = runSelfTest("a", { x: () => true });
    const bad = runSelfTest("b", { y: () => false });
    expect(mergeSelfTestReports([good]).ok).toBe(true);
    expect(mergeSelfTestReports([good, bad])).toMatchObject({ ok: false, checks: [{ module: "a" }, { module: "b" }] });
  });
});
