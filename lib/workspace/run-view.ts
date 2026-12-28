import { MAX_TESTS } from "@/lib/run/limits";
import type { RunCodeResult, TestResult } from "@/lib/run/run-code";
import type { Sample } from "@/lib/statements/capture";

/** What the tests panel shows for a run of the samples or of the custom input. */
export type RunView =
  | { kind: "running" }
  | { kind: "failed"; error: string }
  | { kind: "compile_error"; output: string; timedOut: boolean }
  | { kind: "ran"; results: TestResult[] };

export interface TestInput {
  input: string;
  /** The output to compare against, or null to just run. */
  expected: string | null;
}

export function toRunView(result: RunCodeResult): RunView {
  if (!result.ok) return { kind: "failed", error: result.error };
  if (result.outcome === "compile_error") {
    return { kind: "compile_error", output: result.compileOutput, timedOut: result.timedOut };
  }
  return { kind: "ran", results: result.results };
}

/** The test whose details show first: the first that didn't pass, else the first. */
export function firstToShow(results: readonly TestResult[]): number {
  const index = results.findIndex((result) => result.verdict !== "passed");
  return index === -1 ? 0 : index;
}

/** The samples as the runner's tests, as many as one run takes. */
export function sampleTests(samples: readonly Sample[]): TestInput[] {
  return samples.slice(0, MAX_TESTS).map((sample) => ({ input: sample.input, expected: sample.output }));
}

/** The custom input as a test. With an expected output it is checked like a sample. */
export function customTest(input: string, expected: string): TestInput {
  return { input, expected: expected.trim() === "" ? null : expected };
}

/**
 * A Server Action as the workspace calls it. A request that fails on the way
 * (a dropped connection, a timeout, a redeploy that no longer knows the
 * action) rejects; this answers with `failed` instead, so the panel can say so.
 */
export function orWhenUnreachable<Args extends unknown[], Result>(
  action: (...args: Args) => Promise<Result>,
  failed: Result,
  what: string,
): (...args: Args) => Promise<Result> {
  return async (...args) => {
    try {
      return await action(...args);
    } catch (error: unknown) {
      console.error(`[workspace] ${what} didn't reach the server:`, error);
      return failed;
    }
  };
}
