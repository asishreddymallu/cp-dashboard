import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from "vitest";
import type { TestRun } from "@/lib/run/harness";
import {
  announce,
  customTest,
  firstToShow,
  orWhenUnreachable,
  oversized,
  samplesOutcome,
  sampleTests,
  toRunView,
} from "./run-view";

const RUN: TestRun = { status: "ok", stdout: "3\n", stdoutTruncated: false, stderr: "", exitCode: 0, signal: null, ms: 12 };

describe("oversized", () => {
  const big = "x".repeat(262_145);

  test("lets a run within the runner's caps through", () => {
    expect(oversized("int main() {}", [{ input: "1\n", expected: "2\n" }], "samples")).toBeNull();
  });

  test("names what's over its cap, before anything is sent", () => {
    expect(oversized("x".repeat(65_537), [], "samples")).toBe("Your code is over 64 KB, Codeforces' limit.");
    expect(oversized("", [{ input: big, expected: null }], "custom")).toBe(
      "The custom input is over 256 KB, the most a run takes.",
    );
    expect(oversized("", [{ input: "1", expected: "2" }, { input: "1", expected: big }], "samples")).toBe(
      "Sample 2's expected output is over 256 KB, the most a run takes.",
    );
  });
});

describe("announce", () => {
  test("says a run started", () => {
    expect(announce("samples", { kind: "running" }, 3)).toBe("Running 3 samples");
    expect(announce("samples", { kind: "running" }, 1)).toBe("Running 1 sample");
    expect(announce("custom", { kind: "running" }, 1)).toBe("Running your input");
  });

  test("says how a run of the samples went", () => {
    const passed = { verdict: "passed" as const, run: RUN };
    const wrong = { verdict: "wrong_answer" as const, run: RUN };

    expect(announce("samples", { kind: "ran", results: [passed, passed] }, 2)).toBe("All 2 samples passed");
    expect(announce("samples", { kind: "ran", results: [passed, wrong] }, 2)).toBe("1 of 2 samples passed");
  });

  test("gives one sample's verdict as its chip does, never 'All 1 samples'", () => {
    expect(announce("samples", { kind: "ran", results: [{ verdict: "passed", run: RUN }] }, 1)).toBe("Sample 1 passed");
    expect(announce("samples", { kind: "ran", results: [{ verdict: "wrong_answer", run: RUN }] }, 1)).toBe(
      "Sample 1 wrong answer",
    );
  });

  test("gives the custom input's verdict in words", () => {
    expect(announce("custom", { kind: "ran", results: [{ verdict: "wrong_answer", run: RUN }] }, 1)).toBe(
      "Custom input wrong answer",
    );
  });

  test("says why a run didn't happen or didn't compile", () => {
    expect(announce("samples", { kind: "failed", error: "Couldn't start a sandbox. Try again." }, 2)).toBe(
      "Couldn't start a sandbox. Try again.",
    );
    expect(announce("custom", { kind: "compile_error", output: "", timedOut: false }, 1)).toBe("Compilation error");
    expect(announce("custom", { kind: "compile_error", output: "", timedOut: true }, 1)).toBe(
      "Compilation took too long",
    );
  });
});

describe("samplesOutcome", () => {
  const passed = { verdict: "passed" as const, run: RUN };
  const wrong = { verdict: "wrong_answer" as const, run: RUN };

  test("counts the samples that passed, in the plural only when there are several", () => {
    expect(samplesOutcome([passed, passed, passed])).toBe("All 3 samples passed");
    expect(samplesOutcome([passed, wrong])).toBe("1 of 2 samples passed");
    expect(samplesOutcome([wrong])).toBe("Sample 1 wrong answer");
  });

  test("says when a run came back with nothing", () => {
    expect(samplesOutcome([])).toBe("The run came back without results");
  });
});

describe("toRunView", () => {
  test("shows each test's result after a run", () => {
    const results = [{ verdict: "passed" as const, run: RUN }];

    expect(toRunView({ ok: true, outcome: "ran", results })).toEqual({ kind: "ran", results });
  });

  test("shows the compiler's output when the code doesn't compile", () => {
    expect(toRunView({ ok: true, outcome: "compile_error", compileOutput: "error: ';' expected", timedOut: false })).toEqual({
      kind: "compile_error",
      output: "error: ';' expected",
      timedOut: false,
    });
  });

  test("says why the run couldn't happen", () => {
    expect(toRunView({ ok: false, error: "The run didn't finish. Try again." })).toEqual({
      kind: "failed",
      error: "The run didn't finish. Try again.",
    });
  });
});

describe("firstToShow", () => {
  test("picks the first test that didn't pass", () => {
    const verdicts = ["passed", "wrong_answer", "time_limit"] as const;

    expect(firstToShow(verdicts.map((verdict) => ({ verdict, run: RUN })))).toBe(1);
  });

  test("picks the first test when every one passed", () => {
    expect(firstToShow([{ verdict: "passed", run: RUN }])).toBe(0);
  });
});

describe("sampleTests", () => {
  test("sends each sample's input with the output to compare against", () => {
    expect(sampleTests([{ input: "1\n", output: "3\n" }])).toEqual([{ input: "1\n", expected: "3\n" }]);
  });

  test("sends no more samples than one run takes", () => {
    const samples = Array.from({ length: 12 }, (_, index) => ({ input: `${index}`, output: `${index}` }));

    expect(sampleTests(samples)).toHaveLength(10);
  });
});

describe("customTest", () => {
  test("checks the output when an expected output is given", () => {
    expect(customTest("5\n", "8\n")).toEqual({ input: "5\n", expected: "8\n" });
  });

  test("just runs when the expected output is blank", () => {
    expect(customTest("5\n", " \n")).toEqual({ input: "5\n", expected: null });
  });
});

describe("orWhenUnreachable", () => {
  let consoleError: MockInstance<typeof console.error>;

  beforeEach(() => {
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  test("passes the action's reply through", async () => {
    const send = orWhenUnreachable(async (input: number) => input * 2, -1, "doubling");

    await expect(send(4)).resolves.toBe(8);
  });

  test("answers with the fallback, and logs why, when the request fails on the way", async () => {
    const failure = new TypeError("Failed to fetch");
    const send = orWhenUnreachable(async () => Promise.reject<number>(failure), -1, "doubling");

    await expect(send()).resolves.toBe(-1);
    expect(consoleError).toHaveBeenCalledWith("[workspace] doubling didn't reach the server:", failure);
  });

  test("answers with what the caller makes of an error it knows better", async () => {
    const stale = new Error("Server Action not found");
    const explain = (error: unknown) => (error === stale ? -2 : null);
    const send = orWhenUnreachable(async () => Promise.reject<number>(stale), -1, "doubling", explain);

    await expect(send()).resolves.toBe(-2);
  });
});
