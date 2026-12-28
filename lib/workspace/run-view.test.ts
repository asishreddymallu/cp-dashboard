import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from "vitest";
import type { TestRun } from "@/lib/run/harness";
import { customTest, firstToShow, orWhenUnreachable, sampleTests, toRunView } from "./run-view";

const RUN: TestRun = { status: "ok", stdout: "3\n", stdoutTruncated: false, stderr: "", exitCode: 0, signal: null, ms: 12 };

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
});
