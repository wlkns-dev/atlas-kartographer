/**
 * @module selftest
 * `selfTest()`: runs the self-tests of all library modules (ADR-0011).
 * Fast (milliseconds), deterministic, no I/O; safe to call at game start
 * or from `atlas selftest`.
 * @since 0.1.0
 */

import { coordsSelfTest, geometrySelfTest, modelSelfTest, randomSelfTest } from "./core/selftests.js";
import { mergeSelfTestReports, type SelfTestReport } from "./core/selftest.js";
import { opsSelfTest } from "./ops/selftest.js";
import { runtimeSelfTest } from "./runtime/selftest.js";

export function selfTest(): SelfTestReport {
  return mergeSelfTestReports([
    randomSelfTest(),
    geometrySelfTest(),
    coordsSelfTest(),
    modelSelfTest(),
    runtimeSelfTest(),
    opsSelfTest(),
  ]);
}
