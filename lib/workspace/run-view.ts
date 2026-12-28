import { MAX_CODE_BYTES, MAX_TEST_BYTES, MAX_TESTS } from "@/lib/run/limits";
import type { RunCodeResult, TestResult } from "@/lib/run/run-code";
import type { Sample } from "@/lib/statements/capture";
import { runVerdict } from "./format";

const KB = 1024;

export type RunTarget = "samples" | "custom";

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

/** What each test is called in the panel's words: "Sample 2", "The custom input". */
function testName(target: RunTarget, index: number): string {
  return target === "samples" ? `Sample ${index + 1}` : "The custom input";
}

/**
 * Why a run can't go as it is: something over the runner's caps
 * (lib/run/limits.ts), named, so the panel can say which. Null when it fits.
 */
export function oversized(code: string, tests: readonly TestInput[], target: RunTarget): string | null {
  const bytes = (text: string) => new TextEncoder().encode(text).length;
  if (bytes(code) > MAX_CODE_BYTES) return `Your code is over ${MAX_CODE_BYTES / KB} KB, Codeforces' limit.`;
  const limit = `${MAX_TEST_BYTES / KB} KB, the most a run takes`;
  for (const [index, test] of tests.entries()) {
    if (bytes(test.input) > MAX_TEST_BYTES) return `${testName(target, index)} is over ${limit}.`;
    if (test.expected !== null && bytes(test.expected) > MAX_TEST_BYTES) {
      return `${testName(target, index)}'s expected output is over ${limit}.`;
    }
  }
  return null;
}

/**
 * What a screen reader hears as a run starts and ends, from the tests panel's
 * one live region: the panel's own text comes and goes, so it can't speak.
 */
export function announce(target: RunTarget, view: RunView, count: number): string {
  switch (view.kind) {
    case "running":
      return target === "samples" ? `Running ${count} sample${count === 1 ? "" : "s"}` : "Running your input";
    case "failed":
      return view.error;
    case "compile_error":
      return view.timedOut ? "Compilation took too long" : "Compilation error";
    case "ran":
      if (target === "custom") return runVerdict("Custom input", view.results[0]?.verdict ?? "not_run").label;
      return samplesOutcome(view.results);
  }
}

/**
 * How a run of the samples went, in one line: "All 3 samples passed" or "2 of
 * 3 samples passed", and for a lone sample its own verdict, as its chip says.
 */
export function samplesOutcome(results: readonly TestResult[]): string {
  const [only] = results;
  if (only === undefined) return "The run came back without results";
  if (results.length === 1) return runVerdict(testName("samples", 0), only.verdict).label;
  const passed = results.filter((result) => result.verdict === "passed").length;
  return passed === results.length ? `All ${passed} samples passed` : `${passed} of ${results.length} samples passed`;
}

/**
 * A call to the server as the workspace makes it. A request that fails on
 * the way (a dropped connection, a timeout) rejects; this answers with
 * `failed` instead, so the panel can say so, or with what `explain` makes of
 * the error when it knows better (a redeploy that no longer knows an action).
 */
export function orWhenUnreachable<Args extends unknown[], Result>(
  action: (...args: Args) => Promise<Result>,
  failed: Result,
  what: string,
  explain: (error: unknown) => Result | null = () => null,
): (...args: Args) => Promise<Result> {
  return async (...args) => {
    try {
      return await action(...args);
    } catch (error: unknown) {
      console.error(`[workspace] ${what} didn't reach the server:`, error);
      return explain(error) ?? failed;
    }
  };
}
