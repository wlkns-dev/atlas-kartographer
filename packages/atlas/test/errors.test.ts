import { describe, expect, it } from "vitest";
import { ATLAS_ERROR_CODES, AtlasError, isAtlasError, isAtlasErrorCode, toAtlasErrorJson } from "atlas-kartographer";

describe("AtlasError", () => {
  it("carries code, details and hint and serializes them", () => {
    const err = new AtlasError("ATLAS_REF_UNKNOWN", "Unknown object type 'harbour'", {
      details: { type: "harbour", known: ["harbor"] },
      hint: "Use one of: harbor",
    });
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe("AtlasError");
    expect(err.toJSON()).toEqual({
      code: "ATLAS_REF_UNKNOWN",
      message: "Unknown object type 'harbour'",
      details: { type: "harbour", known: ["harbor"] },
      hint: "Use one of: harbor",
    });
    expect(JSON.parse(JSON.stringify(err))).toEqual(err.toJSON());
  });

  it("omits absent optional fields in JSON", () => {
    expect(new AtlasError("ATLAS_INTERNAL", "x").toJSON()).toEqual({ code: "ATLAS_INTERNAL", message: "x" });
  });

  it("keeps the cause", () => {
    const cause = new Error("disk");
    expect(new AtlasError("ATLAS_INTERNAL", "wrapped", { cause }).cause).toBe(cause);
  });

  it("maps foreign errors to ATLAS_INTERNAL", () => {
    expect(toAtlasErrorJson(new TypeError("boom"))).toEqual({ code: "ATLAS_INTERNAL", message: "boom" });
    expect(toAtlasErrorJson("plain")).toEqual({ code: "ATLAS_INTERNAL", message: "plain" });
    const own = new AtlasError("ATLAS_ID_DUPLICATE", "dup");
    expect(toAtlasErrorJson(own)).toEqual(own.toJSON());
  });

  it("recognizes codes and instances", () => {
    expect(isAtlasErrorCode("ATLAS_MAP_UNKNOWN")).toBe(true);
    expect(isAtlasErrorCode("MAP_UNKNOWN")).toBe(false);
    expect(isAtlasError(new AtlasError("ATLAS_INTERNAL", "x"))).toBe(true);
    expect(isAtlasError(new Error("x"))).toBe(false);
  });

  it("has unique, well-formed codes", () => {
    expect(new Set(ATLAS_ERROR_CODES).size).toBe(ATLAS_ERROR_CODES.length);
    for (const code of ATLAS_ERROR_CODES) expect(code).toMatch(/^ATLAS_[A-Z]+(_[A-Z]+)*$/);
  });
});
