/**
 * @module core/selftest
 * Self-test infrastructure (ADR-0011): fast, deterministic invariant checks
 * that can run in any environment (browser, Node, game build) to detect
 * broken builds or platform differences. No timing, no I/O.
 * @since 0.1.0
 */

import { toAtlasErrorJson } from "./errors.js";

export interface SelfTestCheck {
  readonly module: string;
  readonly name: string;
  readonly ok: boolean;
  /** Failure reason (absent when ok). */
  readonly message?: string;
}

export interface SelfTestReport {
  readonly ok: boolean;
  readonly checks: readonly SelfTestCheck[];
}

/** A check returns true/void on success, false or a message on failure, or throws. */
export type SelfTestFn = () => boolean | string | void;

export function runSelfTest(module: string, checks: Readonly<Record<string, SelfTestFn>>): SelfTestReport {
  const results: SelfTestCheck[] = Object.entries(checks).map(([name, fn]) => {
    try {
      const r = fn();
      if (r === undefined || r === true) return { module, name, ok: true };
      return { module, name, ok: false, message: r === false ? "check returned false" : r };
    } catch (e) {
      const err = toAtlasErrorJson(e);
      return { module, name, ok: false, message: `${err.code}: ${err.message}` };
    }
  });
  return { ok: results.every((c) => c.ok), checks: results };
}

export function mergeSelfTestReports(reports: readonly SelfTestReport[]): SelfTestReport {
  const checks = reports.flatMap((r) => r.checks);
  return { ok: checks.every((c) => c.ok), checks };
}

/** |a - b| <= tol, for every component. */
export const near = (a: readonly number[], b: readonly number[], tol = 1e-9): boolean =>
  a.length === b.length && a.every((x, i) => Math.abs(x - b[i]!) <= tol);
