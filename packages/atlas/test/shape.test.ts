import { describe, expect, it } from "vitest";
import { editDistance, validateShape, type Shape } from "atlas-kartographer";

const v = (shape: Shape, value: unknown, defs = {}) => validateShape(shape, value, defs);

describe("validateShape", () => {
  it("checks primitives", () => {
    expect(v({ kind: "string", minLength: 2, maxLength: 3 }, "a")[0]?.message).toMatch(/at least 2/);
    expect(v({ kind: "string", maxLength: 3 }, "abcd")[0]?.message).toMatch(/at most 3/);
    expect(v({ kind: "string", maxLength: 1 }, "🧭")).toEqual([]); // code points, like JSON Schema
    expect(v({ kind: "string", pattern: "^a+$" }, "ab")[0]?.message).toMatch(/does not match/);
    expect(v({ kind: "number" }, NaN)[0]?.message).toMatch(/finite number/);
    expect(v({ kind: "number", integer: true }, 1.5)[0]?.message).toMatch(/integer/);
    expect(v({ kind: "number", minimum: 0, maximum: 1 }, 2)[0]?.message).toMatch(/<= 1/);
    expect(v({ kind: "number", minimum: 0 }, -1)[0]?.message).toMatch(/>= 0/);
    expect(v({ kind: "number", exclusiveMinimum: 0 }, 0)[0]?.message).toMatch(/> 0/);
    expect(v({ kind: "boolean" }, "true")[0]?.message).toMatch(/boolean/);
    expect(v({ kind: "null" }, 0)[0]?.message).toMatch(/null/);
    expect(v({ kind: "const", value: 1 }, 2)[0]?.message).toBe("Expected 1");
  });

  it("checks arrays and tuples", () => {
    expect(v({ kind: "array", items: { kind: "number" }, minItems: 1 }, [])[0]?.message).toMatch(/at least 1/);
    expect(v({ kind: "array", items: { kind: "number" }, maxItems: 1 }, [1, 2])[0]?.message).toMatch(/at most 1/);
    expect(v({ kind: "array", items: { kind: "number" }, uniqueItems: true }, [1, 2, 1])[0]?.path).toBe("/2");
    expect(v({ kind: "array", items: { kind: "number" } }, [1, "x"])[0]?.path).toBe("/1");
    expect(v({ kind: "array", items: { kind: "number" } }, {})[0]?.message).toMatch(/Expected array/);
    expect(v({ kind: "tuple", items: [{ kind: "number" }, { kind: "number" }] }, [1])[0]?.message).toMatch(/exactly 2/);
    expect(v({ kind: "tuple", items: [{ kind: "number" }] }, "x")[0]?.message).toMatch(/Expected array/);
  });

  it("checks objects with typo hints and escaped pointers", () => {
    const shape: Shape = {
      kind: "object",
      properties: {
        position: { shape: { kind: "number" }, required: true },
        "a/b": { shape: { kind: "number" }, required: false },
      },
    };
    const issues = v(shape, { positon: 1, "a/b": "x" });
    expect(issues).toContainEqual({ path: "", message: "Missing required property 'position'" });
    expect(issues).toContainEqual({
      path: "/positon",
      message: "Unknown property 'positon'",
      hint: "Did you mean 'position'?",
    });
    expect(issues.some((i) => i.path === "/a~1b")).toBe(true);
    expect(v(shape, [])[0]?.message).toMatch(/Expected object/);
  });

  it("checks records, unions, tagged unions and refs", () => {
    const rec: Shape = { kind: "record", keyPattern: "^[a-z]+$", values: { kind: "number" } };
    expect(v(rec, { ok: 1, Bad: 2 }).map((i) => i.path)).toEqual(["/Bad"]);
    expect(v(rec, 3)[0]?.message).toMatch(/Expected object/);
    const u: Shape = { kind: "union", options: [{ kind: "string" }, { kind: "null" }] };
    expect(v(u, null)).toEqual([]);
    expect(v(u, 1)).toHaveLength(1);
    const t: Shape = {
      kind: "tagged",
      tag: "type",
      variants: {
        Point: { kind: "object", properties: { type: { shape: { kind: "const", value: "Point" }, required: true } } },
      },
    };
    expect(v(t, { type: "Pointt" })[0]).toMatchObject({ path: "/type", hint: "Did you mean 'Point'?" });
    expect(v(t, {})[0]?.message).toMatch(/Missing 'type'/);
    expect(v(t, "x")[0]?.message).toMatch(/Expected object/);
    expect(v({ kind: "ref", name: "n" }, "x", { n: { kind: "number" } })).toHaveLength(1);
    expect(() => v({ kind: "ref", name: "missing" }, 1)).toThrowError(/missing/);
    expect(v({ kind: "enum", values: ["circle", "square"] }, "circel")[0]?.hint).toBe("Did you mean 'circle'?");
    expect(v({ kind: "enum", values: ["circle"] }, 5)[0]?.hint).toBeUndefined();
    expect(v({ kind: "jsonObject" }, [])[0]?.message).toMatch(/Expected object/);
  });

  it("computes edit distances", () => {
    expect(editDistance("kitten", "sitting")).toBe(3);
    expect(editDistance("", "abc")).toBe(3);
  });
});
