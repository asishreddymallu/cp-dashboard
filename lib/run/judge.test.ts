import { describe, expect, test } from "vitest";
import type { TestRun } from "./harness";
import { sameOutput, verdictFor } from "./judge";
import { LANGUAGE_IDS, LANGUAGES, isLanguageId } from "./languages";
import { runLimitMs } from "./limits";

function run(overrides: Partial<TestRun> = {}): TestRun {
  return { status: "ok", stdout: "", stdoutTruncated: false, stderr: "", exitCode: 0, signal: null, ms: 3, ...overrides };
}

describe("LANGUAGES", () => {
  test("compiles C++ with the snapshot's flags, ONLINE_JUDGE as on Codeforces, and no unused-result warnings", () => {
    const flags = ["-std=c++20", "-O2", "-DONLINE_JUDGE", "-Wno-unused-result"];
    expect(LANGUAGES.cpp.compile).toEqual(["g++", ...flags, "-o", "solution", "solution.cpp"]);
    expect(LANGUAGES.cpp.run).toEqual(["./solution"]);
  });

  test("runs Python without a compile step", () => {
    expect(LANGUAGES.python).toMatchObject({ fileName: "solution.py", compile: null, run: ["python3", "solution.py"] });
  });

  test("uses ids that cp_drafts and cp_templates accept", () => {
    for (const id of LANGUAGE_IDS) expect(id).toMatch(/^[a-z][a-z0-9]{0,19}$/);
  });

  test("knows only the languages the runner has", () => {
    expect(isLanguageId("cpp")).toBe(true);
    expect(isLanguageId("python")).toBe(true);
    expect(isLanguageId("java")).toBe(false);
    expect(isLanguageId(3)).toBe(false);
  });
});

describe("runLimitMs", () => {
  test("gives a run twice the problem's time limit, but never over 10 s", () => {
    expect(runLimitMs(2000)).toBe(4000);
    expect(runLimitMs(6000)).toBe(10_000);
  });

  test("gives 5 s when the problem's time limit isn't known", () => {
    expect(runLimitMs(null)).toBe(5000);
  });
});

describe("sameOutput", () => {
  test("ignores how the whitespace is spread", () => {
    expect(sameOutput("1 2\n3\n", "1\n2 3")).toBe(true);
    expect(sameOutput("", "  \n")).toBe(true);
  });

  test("compares every token, case included", () => {
    expect(sameOutput("1 2", "1 2 3")).toBe(false);
    expect(sameOutput("YES", "yes")).toBe(false);
  });
});

describe("verdictFor", () => {
  test("passes a run whose output matches the expected one", () => {
    expect(verdictFor(run({ stdout: "3\n7\n" }), "3 7")).toBe("passed");
  });

  test("calls a different output a wrong answer", () => {
    expect(verdictFor(run({ stdout: "3\n8\n" }), "3 7")).toBe("wrong_answer");
  });

  test("only reports the output when there's nothing to compare it with", () => {
    expect(verdictFor(run({ stdout: "42\n" }), null)).toBe("ran");
  });

  test.each([
    ["time_limit", "time_limit"],
    ["output_limit", "output_limit"],
    ["runtime_error", "runtime_error"],
    ["skipped", "not_run"],
  ] as const)("reports a run that ended in %s as %s, whatever it printed", (status, verdict) => {
    expect(verdictFor(run({ status, stdout: "3 7" }), "3 7")).toBe(verdict);
  });

  test("calls output cut short wrong when the tokens it kept already differ", () => {
    expect(verdictFor(run({ stdout: "1 9 3", stdoutTruncated: true }), "1 2 3 4")).toBe("wrong_answer");
  });

  test("calls output cut short wrong when it already has more tokens than expected", () => {
    expect(verdictFor(run({ stdout: "1 2 3 ", stdoutTruncated: true }), "1 2")).toBe("wrong_answer");
  });

  test("can't call output cut short either way while what it kept still matches", () => {
    // Padding can push right output past the kept start; the last token may be cut too.
    expect(verdictFor(run({ stdout: "1      2      ", stdoutTruncated: true }), "1 2")).toBe("ran");
    expect(verdictFor(run({ stdout: "1 2 3", stdoutTruncated: true }), "1 2 345")).toBe("ran");
  });
});
