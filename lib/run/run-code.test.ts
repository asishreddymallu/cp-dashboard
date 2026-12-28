import { describe, expect, test, vi } from "vitest";
import type { TestRun } from "./harness";
import { runCode } from "./run-code";
import type { RunOutcome, RunRequest } from "./sandbox-runner";

const VALID = {
  language: "cpp",
  code: "int main() {}",
  tests: [
    { input: "1 2\n", expected: "3" },
    { input: "3 4\n", expected: "8" },
  ],
  timeLimitMs: 2000,
};
const OK: TestRun = { status: "ok", stdout: "3\n", stdoutTruncated: false, stderr: "", exitCode: 0, signal: null, ms: 4 };

function deps(outcome: RunOutcome = { kind: "ran", compileMs: 800, runs: [OK, { ...OK, stdout: "7\n" }] }) {
  const run = vi.fn<(request: RunRequest) => Promise<RunOutcome>>(async () => outcome);
  return { isOwner: async () => true, run };
}

describe("runCode", () => {
  test("runs the inputs with the problem's run limit and judges each against its expected output", async () => {
    const { run, ...rest } = deps();

    const result = await runCode(VALID, { ...rest, run });

    expect(run).toHaveBeenCalledWith({ language: "cpp", code: "int main() {}", inputs: ["1 2\n", "3 4\n"], runLimitMs: 4000 });
    expect(result).toMatchObject({
      ok: true,
      outcome: "ran",
      results: [
        { verdict: "passed", run: { stdout: "3\n" } },
        { verdict: "wrong_answer", run: { stdout: "7\n" } },
      ],
    });
  });

  test("runs custom input without an expected output, under the default limit", async () => {
    const { run } = deps({ kind: "ran", compileMs: null, runs: [OK] });

    const result = await runCode(
      { ...VALID, language: "python", tests: [{ input: "1 2\n", expected: null }], timeLimitMs: null },
      { isOwner: async () => true, run },
    );

    expect(run).toHaveBeenCalledWith(expect.objectContaining({ language: "python", runLimitMs: 5000 }));
    expect(result).toMatchObject({ ok: true, outcome: "ran", results: [{ verdict: "ran" }] });
  });

  test("mends a lone surrogate, which UTF-8 files can't hold, before running", async () => {
    const { run } = deps({ kind: "ran", compileMs: null, runs: [OK] });

    await runCode({ ...VALID, tests: [{ input: "a\ud800b", expected: null }] }, { isOwner: async () => true, run });

    expect(run).toHaveBeenCalledWith(expect.objectContaining({ inputs: ["a\ufffdb"] }));
  });

  test("passes on the compiler's message", async () => {
    const { run } = deps({ kind: "compile_error", output: "error: x", timedOut: false });

    await expect(runCode(VALID, { isOwner: async () => true, run })).resolves.toEqual({
      ok: true,
      outcome: "compile_error",
      compileOutput: "error: x",
      timedOut: false,
    });
  });

  test("passes on why the runner couldn't run", async () => {
    const { run } = deps({ kind: "unavailable", reason: "Couldn't start a sandbox. Try again." });

    await expect(runCode(VALID, { isOwner: async () => true, run })).resolves.toEqual({
      ok: false,
      error: "Couldn't start a sandbox. Try again.",
    });
  });

  test("runs nothing for anyone but the owner", async () => {
    const { run } = deps();

    await expect(runCode(VALID, { isOwner: async () => false, run })).resolves.toEqual({
      ok: false,
      error: "You're signed out. Sign in again to run code.",
    });
    expect(run).not.toHaveBeenCalled();
  });

  test("says when the runner isn't set up", async () => {
    await expect(runCode(VALID, { isOwner: async () => true, run: null })).resolves.toEqual({
      ok: false,
      error: "The runner isn't set up: RUNNER_SNAPSHOT_ID is missing.",
    });
  });

  test.each([
    ["an unknown language", { language: "java" }],
    ["code over 64 KB", { code: "x".repeat(65_537) }],
    ["no tests", { tests: [] }],
    ["more than 10 tests", { tests: Array.from({ length: 11 }, () => ({ input: "", expected: null })) }],
    ["an input over 256 KB", { tests: [{ input: "x".repeat(262_145), expected: null }] }],
    ["a time limit that isn't positive", { timeLimitMs: 0 }],
    ["something that isn't a request at all", null],
  ])("turns down %s without running anything", async (_, change) => {
    const { run } = deps();
    const input = change === null ? null : { ...VALID, ...change };

    await expect(runCode(input, { isOwner: async () => true, run })).resolves.toEqual({
      ok: false,
      error: "That run request isn't one the runner can take.",
    });
    expect(run).not.toHaveBeenCalled();
  });
});
