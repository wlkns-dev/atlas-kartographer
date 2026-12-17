import { describe, expect, it } from "vitest";
import {
  countBySeverity,
  hasErrors,
  validateDocument,
  validateMap,
  validateProject,
  validateRuntimeState,
  type Diagnostic,
} from "atlas-kartographer";
import { loadExample, mutable } from "./helpers/examples.js";

const brief = (ds: readonly Diagnostic[]) => ds.map((d) => `${d.severity}:${d.code}:${d.map ?? "-"}:${d.path}`);

function withMutation(fn: (s: ReturnType<typeof mutable>) => void) {
  const { state } = loadExample();
  const s = mutable(state);
  fn(s);
  return validateProject(s);
}

describe("neutral example", () => {
  it("is valid without errors or warnings", () => {
    const { state, runtime } = loadExample();
    expect(validateProject(state)).toEqual([]);
    expect(validateRuntimeState(runtime, state)).toEqual([]);
  });

  it("checks asset existence through the resolver", () => {
    const { state } = loadExample();
    const ds = validateProject(state, { assetExists: (p) => p !== "assets/archipelago-east.svg" });
    expect(brief(ds)).toEqual(["error:ATLAS_ASSET_MISSING:archipelago:/regions/0/background/asset"]);
    expect(ds[0]!.file).toBe("maps/archipelago.map.json");
  });
});

describe("structural errors", () => {
  it("reports schema violations with file, map and hints and skips semantic checks", () => {
    const ds = withMutation((s) => {
      s.maps[0].objects[0].positon = [1, 2];
    });
    expect(ds).toEqual([
      {
        severity: "error",
        code: "ATLAS_SCHEMA_INVALID",
        message: "Unknown property 'positon'",
        path: "/objects/0/positon",
        file: "maps/archipelago.map.json",
        map: "archipelago",
      },
    ]);
  });

  it("validates a broken project without crashing on maps", () => {
    const ds = withMutation((s) => {
      delete s.project.maps;
    });
    expect(brief(ds)[0]).toBe("error:ATLAS_SCHEMA_INVALID:-:");
    expect(hasErrors(ds)).toBe(true);
  });

  it("validates standalone documents", () => {
    expect(validateDocument("map", { schemaVersion: 1 }).length).toBeGreaterThan(0);
  });
});

describe("project rules", () => {
  it("detects duplicates and unknown styles", () => {
    const ds = withMutation((s) => {
      s.project.objectTypes.push({ ...s.project.objectTypes[0] });
      s.project.areaTypes[1].style = "nope";
    });
    expect(brief(ds)).toEqual([
      "error:ATLAS_ID_DUPLICATE:-:/objectTypes/4",
      "error:ATLAS_REF_UNKNOWN:-:/areaTypes/1/style",
    ]);
  });

  it("detects maps that are listed but not loaded, and loaded but not listed", () => {
    const missing = withMutation((s) => s.maps.pop());
    expect(brief(missing)).toContain("error:ATLAS_REF_UNKNOWN:-:/maps/1");
    const extra = withMutation((s) => {
      s.project.maps.pop();
    });
    expect(brief(extra)).toContain("warning:ATLAS_MAP_UNREFERENCED:-:/maps");
    const twice = withMutation((s) => s.maps.push(mutable(s.maps[0])));
    expect(brief(twice)).toContain("error:ATLAS_ID_DUPLICATE:-:/maps/2");
    const sameFile = withMutation((s) => {
      s.project.maps[1].file = s.project.maps[0].file;
    });
    expect(brief(sameFile)).toContain("error:ATLAS_ID_DUPLICATE:-:/maps/1");
  });
});

describe("map rules", () => {
  it("reports unknown references with suggestions", () => {
    const ds = withMutation((s) => {
      const o = s.maps[0].objects[0];
      o.type = "setlement";
      o.layer = "plaecs";
      o.region = "nowhere";
      o.style = "missing";
    });
    const byPath = Object.fromEntries(ds.map((d) => [d.path, d]));
    expect(byPath["/objects/0/type"]).toMatchObject({ code: "ATLAS_REF_UNKNOWN", hint: "Did you mean 'settlement'?" });
    expect(byPath["/objects/0/layer"]).toMatchObject({ code: "ATLAS_REF_UNKNOWN", hint: "Did you mean 'places'?" });
    expect(byPath["/objects/0/region"]?.hint).toBe("Known: east, west");
    expect(byPath["/objects/0/style"]?.code).toBe("ATLAS_REF_UNKNOWN");
  });

  it("enforces geometry types of object types and the default layer", () => {
    const ds = withMutation((s) => {
      s.maps[0].objects[0].geometry = {
        type: "LineString",
        coordinates: [
          [0, 0],
          [1, 1],
        ],
      };
      s.project.objectTypes.find((t: { id: string }) => t.id === "path").defaultLayer = "gone";
    });
    expect(brief(ds)).toEqual([
      "error:ATLAS_GEOMETRY_TYPE_NOT_ALLOWED:archipelago:/objects/0/geometry/type",
      "error:ATLAS_REF_UNKNOWN:archipelago:/objects/3",
    ]);
  });

  it("reports geometry problems and out-of-bounds geometry", () => {
    const ds = withMutation((s) => {
      s.maps[0].areas[0].geometry.coordinates[0].pop(); // ring no longer closed
      s.maps[0].objects[4].geometry.coordinates = [5000, 5000];
    });
    expect(brief(ds)).toEqual([
      "warning:ATLAS_OBJECT_OUT_OF_BOUNDS:archipelago:/objects/4/geometry",
      "error:ATLAS_GEOMETRY_INVALID:archipelago:/areas/0/geometry/coordinates/0",
    ]);
    expect(countBySeverity(ds)).toEqual({ error: 1, warning: 1, info: 0 });
  });

  it("reports duplicate ids per map but allows the same id in different maps", () => {
    const dup = withMutation((s) => s.maps[0].objects.push(mutable(s.maps[0].objects[0])));
    expect(brief(dup)).toEqual(["error:ATLAS_ID_DUPLICATE:archipelago:/objects/5"]);
    // Layer 'places' exists in both maps: allowed.
    expect(withMutation(() => {})).toEqual([]);
  });

  it("reports singular placements", () => {
    const ds = withMutation((s) => {
      s.maps[0].regions[0].background.placement = { type: "affine", matrix: [1, 2, 2, 4, 0, 0] };
    });
    expect(brief(ds)).toEqual(["error:ATLAS_REGION_PLACEMENT_SINGULAR:archipelago:/regions/0/background/placement"]);
  });

  it("checks links and parent references across maps", () => {
    const ds = withMutation((s) => {
      s.maps[0].objects[1].links = [
        { rel: "detail", map: "harbour-town" },
        { rel: "x", object: "ghost" },
        { rel: "y", area: "ghost" },
      ];
      s.maps[1].parent = { map: "archipelago", object: "ghost" };
    });
    expect(brief(ds)).toEqual([
      "error:ATLAS_REF_UNKNOWN:archipelago:/objects/1/links/0/map",
      "error:ATLAS_REF_UNKNOWN:archipelago:/objects/1/links/1/object",
      "error:ATLAS_REF_UNKNOWN:archipelago:/objects/1/links/2/area",
      "error:ATLAS_REF_UNKNOWN:harbor-town:/parent/object",
    ]);
    expect(ds[0]!.hint).toBe("Did you mean 'harbor-town'?");
    const noParent = withMutation((s) => {
      s.maps[1].parent = { map: "atlantis" };
    });
    expect(brief(noParent)).toEqual(["error:ATLAS_REF_UNKNOWN:harbor-town:/parent/map"]);
  });

  it("validates a map without project context (project rules skipped)", () => {
    const { state } = loadExample();
    const m = mutable(state.maps[0]);
    m.objects[0].type = "anything";
    expect(validateMap(m)).toEqual([]);
  });

  it("checks icon assets in styles", () => {
    const { state } = loadExample();
    const s = mutable(state);
    s.project.styles.settlement.marker.icon = "icons/town.svg";
    s.project.styles.settlement.states.current.marker.icon = "icons/current.svg";
    const ds = validateProject(s, { assetExists: (p) => !p.startsWith("icons/") });
    expect(brief(ds)).toEqual([
      "error:ATLAS_ASSET_MISSING:-:/styles/settlement/marker/icon",
      "error:ATLAS_ASSET_MISSING:-:/styles/settlement/marker/icon",
    ]);
  });
});

describe("runtime state rules", () => {
  it("detects unknown maps, id collisions, orphaned overrides and bad objects", () => {
    const { state, runtime } = loadExample();
    const r = mutable(runtime);
    r.maps.atlantis = {};
    r.maps.archipelago.objects.push({ ...r.maps.archipelago.objects[0] });
    r.maps.archipelago.objects.push({ ...r.maps.archipelago.objects[0], id: "eastport" });
    r.maps.archipelago.objects.push({ ...r.maps.archipelago.objects[0], id: "beacon-2", type: "ghost" });
    r.maps.archipelago.overrides.ghost = { visible: false };
    r.maps.archipelago.layers = { nope: { visible: false } };
    expect(brief(validateRuntimeState(r, state))).toEqual([
      "error:ATLAS_ID_DUPLICATE:-:/maps/archipelago/objects/1/id",
      "error:ATLAS_ID_DUPLICATE:-:/maps/archipelago/objects/2/id",
      "error:ATLAS_REF_UNKNOWN:-:/maps/archipelago/objects/3/type",
      "warning:ATLAS_REF_ORPHANED:-:/maps/archipelago/overrides/ghost",
      "warning:ATLAS_REF_ORPHANED:-:/maps/archipelago/layers/nope",
      "error:ATLAS_MAP_UNKNOWN:-:/maps/atlantis",
    ]);
  });

  it("rejects geometry overrides structurally", () => {
    const { state, runtime } = loadExample();
    const r = mutable(runtime);
    r.maps.archipelago.overrides.northhaven.geometry = { type: "Point", coordinates: [0, 0] };
    expect(brief(validateRuntimeState(r, state))).toEqual([
      "error:ATLAS_SCHEMA_INVALID:-:/maps/archipelago/overrides/northhaven/geometry",
    ]);
  });
});
