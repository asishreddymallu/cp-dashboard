import { z } from "zod";
import type { TestRun } from "./harness";
import { verdictFor, type Verdict } from "./judge";
import { LANGUAGE_IDS } from "./languages";
import { MAX_CODE_BYTES, MAX_TEST_BYTES, MAX_TESTS, runLimitMs } from "./limits";
import type { RunOutcome, RunRequest } from "./sandbox-runner";

/**
 * Text within `limit` UTF-8 bytes. A lone UTF-16 surrogate (malformed text
 * pasted from somewhere) becomes U+FFFD first: the harness writes files as
 * UTF-8, which can't hold one.
 */
const withinBytes = (limit: number) =>
  z
    .string()
    .transform((text) => text.toWellFormed())
    .refine((text) => new TextEncoder().encode(text).length <= limit);

const runCodeInputSchema = z.object({
  language: z.enum(LANGUAGE_IDS),
  code: withinBytes(MAX_CODE_BYTES),
  tests: z
    .array(z.object({ input: withinBytes(MAX_TEST_BYTES), expected: withinBytes(MAX_TEST_BYTES).nullable() }))
    .min(1)
    .max(MAX_TESTS),
  /** The problem's time limit, when its statement gave one. */
  timeLimitMs: z.number().int().positive().nullable(),
});

export type RunCodeInput = z.infer<typeof runCodeInputSchema>;

export interface TestResult {
  verdict: Verdict;
  run: TestRun;
}

export type RunCodeResult =
  | { ok: true; outcome: "ran"; results: TestResult[] }
  | { ok: true; outcome: "compile_error"; compileOutput: string; timedOut: boolean }
  | { ok: false; error: string };

export interface RunCodeDeps {
  isOwner: () => Promise<boolean>;
  /** The runner, or null when RUNNER_SNAPSHOT_ID isn't set. */
  run: ((request: RunRequest) => Promise<RunOutcome>) | null;
}

/** The workspace's Run: for the owner only, with the request checked before anything starts. */
export async function runCode(input: unknown, deps: RunCodeDeps): Promise<RunCodeResult> {
  if (!(await deps.isOwner())) return { ok: false, error: "You're signed out. Sign in again to run code." };
  if (!deps.run) return { ok: false, error: "The runner isn't set up: RUNNER_SNAPSHOT_ID is missing." };

  const parsed = runCodeInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That run request isn't one the runner can take." };
  const { language, code, tests, timeLimitMs } = parsed.data;

  const outcome = await deps.run({
    language,
    code,
    inputs: tests.map(({ input: testInput }) => testInput),
    runLimitMs: runLimitMs(timeLimitMs),
  });
  if (outcome.kind === "unavailable") return { ok: false, error: outcome.reason };
  if (outcome.kind === "compile_error") {
    return { ok: true, outcome: "compile_error", compileOutput: outcome.output, timedOut: outcome.timedOut };
  }
  return {
    ok: true,
    outcome: "ran",
    results: outcome.runs.map((run, index) => ({ verdict: verdictFor(run, tests[index]?.expected ?? null), run })),
  };
}
