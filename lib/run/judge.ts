import type { TestRun } from "./harness";

/**
 * How a test came out, as the tests panel shows it. "ran" is output with
 * nothing to compare it with: a custom input with no expected output, or
 * output too long to compare in full.
 */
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
  if (run.stdoutTruncated) return truncatedVerdict(expected, run.stdout);
  return sameOutput(expected, run.stdout) ? "passed" : "wrong_answer";
}

/**
 * Output cut short (only its start is kept) can't be compared whole. It is
 * certainly wrong when the tokens it has already differ from the expected
 * ones, or outnumber them; otherwise the rest may be only whitespace, so it
 * can't be called either way.
 */
function truncatedVerdict(expected: string, head: string): Verdict {
  const want = tokens(expected);
  const got = tokens(head);
  // The cut can fall inside the last token.
  if (!/\s$/.test(head)) got.pop();
  if (got.length > want.length) return "wrong_answer";
  return got.every((token, index) => token === want[index]) ? "ran" : "wrong_answer";
}
