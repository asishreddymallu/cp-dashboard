/*
 * What one "Run" may use. A click starts a sandbox (about 1.5 s), compiles
 * (at most 30 s) and runs the tests (at most 20 s together), so it always
 * answers within the run route's 90 s (app/api/run/route.ts).
 *
 * No imports here: the workspace checks sizes in the browser against the
 * same caps the server enforces.
 */

/** Codeforces' own limit on a submission's source; cp_drafts' and cp_templates' too. */
export const MAX_CODE_BYTES = 65_536;
/** A test's input or expected output: samples are small; a custom input can be bigger. */
export const MAX_TEST_BYTES = 262_144;
/** The stack a run gets: Codeforces links with 256 MB, so recursion that passes there passes here. */
export const STACK_LIMIT_BYTES = 256 * 1024 * 1024;

export const COMPILE_LIMIT_MS = 30_000;
/** A run's limit when the problem's own time limit isn't known. */
export const DEFAULT_RUN_LIMIT_MS = 5_000;
export const MAX_RUN_LIMIT_MS = 10_000;
/** All of a click's runs together; the ones left once it's spent aren't run. */
export const RUN_BUDGET_MS = 20_000;
/** Output kept from each run, to show and compare. */
export const KEPT_OUTPUT_BYTES = 65_536;
/** Output a run may write before it's stopped. */
export const WRITE_LIMIT_BYTES = 4 * 1024 * 1024;
/** Tests per click: a problem's samples, or one custom input. */
export const MAX_TESTS = 10;

/** Twice the problem's time limit, or 5 s when it isn't known; never over 10 s. */
export function runLimitMs(problemLimitMs: number | null): number {
  if (problemLimitMs === null) return DEFAULT_RUN_LIMIT_MS;
  return Math.min(2 * problemLimitMs, MAX_RUN_LIMIT_MS);
}
