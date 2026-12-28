import type { TestRun } from "./harness";
import { KEPT_OUTPUT_BYTES } from "./limits";

/** How a test came out, as the tests panel shows it. "ran" is a custom input with nothing to compare. */
export type Verdict = "passed" | "wrong_answer" | "ran" | "runtime_error" | "time_limit" | "output_limit" | "not_run";

/**
 * Two outputs match when their whitespace-separated tokens do, as most
 * Codeforces checkers compare them. A problem that accepts several answers
 * can still be right when this says no; the panel says so.
 */
export function sameOutput(expected: string, actual: string): boolean {
  const want = tokens(expected);
  const got = tokens(actual);
  return want.length === got.length && want.every((token, index) => token === got[index]);
}

function tokens(text: string): string[] {
  return text.split(/\s+/).filter((token) => token !== "");
}

/** A run's verdict against the expected output, or "ran" when there's none to compare with. */
export function verdictFor(run: TestRun, expected: string | null): Verdict {
  if (run.status === "skipped") return "not_run";
  if (run.status !== "ok") return run.status;
  if (expected === null) return "ran";
  // Output cut short can't be compared whole, unless the expected output was even longer.
  if (run.stdoutTruncated) {
    return new TextEncoder().encode(expected).length > KEPT_OUTPUT_BYTES ? "ran" : "wrong_answer";
  }
  return sameOutput(expected, run.stdout) ? "passed" : "wrong_answer";
}
