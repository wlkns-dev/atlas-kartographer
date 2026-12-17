/**
 * @module ops/selftest
 * Self-test of the operations module (ADR-0011).
 * @since 0.1.0
 */

import { runSelfTest, type SelfTestReport } from "../core/selftest.js";
import type { ProjectState } from "../core/model/types.js";
import { applyOperations } from "./apply.js";

export function opsSelfTest(): SelfTestReport {
  const state: ProjectState = {
    project: {
      schemaVersion: 1,
      id: "selftest",
      name: "Self test",
      maps: [],
      objectTypes: [{ id: "marker", name: "Marker", geometry: ["Point"] }],
    },
    maps: [],
  };
  return runSelfTest("ops", {
    "apply and undo restore the revision": () => {
      const r = applyOperations(state, [
        { op: "map.create", value: { id: "m", name: "M", bounds: { x: 0, y: 0, width: 10, height: 10 } } },
        {
          op: "object.create",
          map: "m",
          value: { id: "a", type: "marker", name: "A", geometry: { type: "Point", coordinates: [1, 2] } },
        },
      ]);
      if (!r.ok) return `apply failed: ${r.error.code} ${r.error.message}`;
      const undo = applyOperations(r.state, r.inverse);
      if (!undo.ok) return `undo failed: ${undo.error.code}`;
      return undo.revision === r.previousRevision;
    },
    "failing batch is rejected atomically": () => {
      const r = applyOperations(state, [{ op: "object.remove", map: "missing", id: "a" }]);
      return !r.ok && r.error.code === "ATLAS_MAP_UNKNOWN" && r.failedIndex === 0;
    },
  });
}
