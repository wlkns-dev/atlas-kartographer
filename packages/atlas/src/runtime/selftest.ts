/**
 * @module runtime/selftest
 * Self-test of the runtime overlay (ADR-0011).
 * @since 0.3.0
 */

import { runSelfTest, type SelfTestReport } from "../core/selftest.js";
import type { MapDefinition, ProjectDefinition } from "../core/model/types.js";
import { createAtlas } from "./atlas.js";

const PROJECT: ProjectDefinition = {
  schemaVersion: 1,
  id: "selftest",
  name: "Self test",
  maps: [{ id: "m", file: "maps/m.map.json" }],
  objectTypes: [{ id: "marker", name: "Marker", geometry: ["Point"] }],
};
const MAP: MapDefinition = {
  schemaVersion: 1,
  id: "m",
  name: "M",
  bounds: { x: 0, y: 0, width: 10, height: 10 },
  regions: [],
  layers: [{ id: "base", name: "Base", order: 0 }],
  objects: [{ id: "s", type: "marker", name: "S", geometry: { type: "Point", coordinates: [1, 1] } }],
  areas: [],
};

export function runtimeSelfTest(): SelfTestReport {
  const setup = () => {
    const atlas = createAtlas();
    const diagnostics = atlas.loadProject(PROJECT, [MAP]);
    if (diagnostics.length) throw new Error(`self-test project invalid: ${diagnostics[0]!.message}`);
    return atlas;
  };
  return runSelfTest("runtime", {
    "snapshot and restore round-trip the overlay": () => {
      const a = setup();
      const m = a.map("m");
      m.objects.create({ id: "d", type: "marker", name: "D", geometry: { type: "Point", coordinates: [2, 2] } });
      m.objects.setState("s", "current");
      const snap = a.runtime.snapshot();
      const b = setup();
      const diagnostics = b.runtime.restore(snap);
      return diagnostics.length === 0 && JSON.stringify(b.runtime.snapshot()) === JSON.stringify(snap);
    },
    "static geometry is immutable": () => {
      const m = setup().map("m");
      try {
        m.objects.move("s", [3, 3]);
        return false;
      } catch (e) {
        return (e as { code?: string }).code === "ATLAS_OBJECT_STATIC_IMMUTABLE";
      }
    },
    "placement is deterministic and valid": () => {
      const c = { minDistanceToObjects: { distance: 2 } };
      const a = setup().map("m").positions.randomMany(3, c);
      const m = setup().map("m");
      const b = m.positions.randomMany(3, c);
      return (
        JSON.stringify(a) === JSON.stringify(b) &&
        a.every((r) => r.ok && m.positions.validate(r.position, c).valid) &&
        m.objects.query({ within: { circle: { center: [0, 0], radius: 2 } } }).length === 1
      );
    },
    "expire removes due objects only": () => {
      const a = setup();
      const m = a.map("m");
      const p = { type: "marker", name: "X", geometry: { type: "Point" as const, coordinates: [5, 5] as const } };
      m.objects.create({ ...p, id: "a", lifecycle: { expiresAt: 5 } });
      m.objects.create({ ...p, id: "b", lifecycle: { expiresAt: 9 } });
      return a.runtime.expire(5).join() === "a" && m.objects.origin("b") === "dynamic";
    },
  });
}
