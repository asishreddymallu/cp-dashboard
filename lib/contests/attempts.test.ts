import { describe, expect, it } from "vitest";
import { attemptNotes } from "./attempts";

describe("attemptNotes", () => {
  it("has nothing to say about a problem with no failed tries", () => {
    expect(attemptNotes({ wrongAttempts: 0, failedTest1: 0 })).toEqual([]);
  });

  it("counts wrong attempts, and says a failure on test 1 as that, not as 'wrong'", () => {
    expect(attemptNotes({ wrongAttempts: 1, failedTest1: 0 })).toEqual(["1 wrong"]);
    expect(attemptNotes({ wrongAttempts: 0, failedTest1: 1 })).toEqual(["failed test 1"]);
  });

  it("says how many times when it was more than once", () => {
    expect(attemptNotes({ wrongAttempts: 0, failedTest1: 3 })).toEqual(["failed test 1 ×3"]);
  });

  it("lists wrong attempts first when you have both", () => {
    expect(attemptNotes({ wrongAttempts: 2, failedTest1: 1 })).toEqual(["2 wrong", "failed test 1"]);
  });
});
