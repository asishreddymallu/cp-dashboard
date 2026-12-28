import { describe, expect, test } from "vitest";
import {
  crashReason,
  formatMemoryLimit,
  formatTimeLimit,
  nameFromTitle,
  runVerdict,
  submissionVerdict,
} from "./format";

describe("formatTimeLimit", () => {
  test.each([
    [2000, "2 s"],
    [1500, "1.5 s"],
    [250, "0.25 s"],
  ])("shows %i ms as %s", (ms, text) => {
    expect(formatTimeLimit(ms)).toBe(text);
  });
});

describe("formatMemoryLimit", () => {
  test("shows megabytes as Codeforces does", () => {
    expect(formatMemoryLimit(256)).toBe("256 MB");
  });
});

describe("nameFromTitle", () => {
  test.each([
    ["F. Final Boss", "Final Boss"],
    ["E2. Game (Hard Version)", "Game (Hard Version)"],
    ["No index here", "No index here"],
  ])("reads %j as %j", (title, name) => {
    expect(nameFromTitle(title)).toBe(name);
  });
});

describe("runVerdict", () => {
  test.each([
    ["passed", "ok", "Sample 1 passed"],
    ["wrong_answer", "bad", "Sample 1 wrong answer"],
    ["runtime_error", "bad", "Sample 1 runtime error"],
    ["time_limit", "bad", "Sample 1 time limit exceeded"],
    ["output_limit", "bad", "Sample 1 output limit exceeded"],
    ["ran", "neutral", "Sample 1 ran"],
    ["not_run", "neutral", "Sample 1 not run"],
  ] as const)("words %s as a %s %j", (verdict, tone, label) => {
    expect(runVerdict("Sample 1", verdict)).toEqual({ tone, label });
  });
});

describe("crashReason", () => {
  test.each([
    [11, "Segmentation fault (signal 11)"],
    [8, "Arithmetic error, such as dividing by zero (signal 8)"],
    [6, "Aborted (signal 6)"],
    [9, "Killed (signal 9)"],
    [4, "Stopped by signal 4"],
  ])("names signal %i", (signal, reason) => {
    expect(crashReason({ exitCode: null, signal })).toBe(reason);
  });

  test("gives the exit code of a program that returned an error", () => {
    expect(crashReason({ exitCode: 3, signal: null })).toBe("Exited with code 3");
  });

  test("has nothing to say about a clean exit", () => {
    expect(crashReason({ exitCode: 0, signal: null })).toBeNull();
  });
});

describe("submissionVerdict", () => {
  test.each([
    ["OK", 10, { tone: "ok", label: "Accepted" }],
    ["WRONG_ANSWER", 2, { tone: "bad", label: "Wrong answer on test 3" }],
    ["TIME_LIMIT_EXCEEDED", 0, { tone: "bad", label: "Time limit exceeded on test 1" }],
    ["MEMORY_LIMIT_EXCEEDED", null, { tone: "bad", label: "Memory limit exceeded" }],
    ["COMPILATION_ERROR", 0, { tone: "bad", label: "Compilation error" }],
    ["CHALLENGED", 30, { tone: "bad", label: "Hacked" }],
    ["TESTING", 0, { tone: "neutral", label: "Testing" }],
    ["SKIPPED", 0, { tone: "neutral", label: "Skipped" }],
    ["SECURITY_VIOLATED", 0, { tone: "bad", label: "Security violated" }],
  ])("words %s as Codeforces does", (verdict, passedTestCount, view) => {
    expect(submissionVerdict(verdict, passedTestCount)).toEqual(view);
  });

  test("words a live round's pretest verdicts as Codeforces does", () => {
    expect(submissionVerdict("OK", 8, true)).toEqual({ tone: "ok", label: "Pretests passed" });
    expect(submissionVerdict("WRONG_ANSWER", 2, true)).toEqual({ tone: "bad", label: "Wrong answer on pretest 3" });
  });
});
