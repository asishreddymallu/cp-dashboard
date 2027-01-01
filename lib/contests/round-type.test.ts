import { describe, expect, test } from "vitest";
import { roundTypeOf } from "./round-type";

describe("roundTypeOf: a round's type from its name, as cp_round_type() reads it", () => {
  test.each([
    ["Codeforces Round 1001 (Div. 1)", "div1"],
    ["Codeforces Round 1001 (Div. 2)", "div2"],
    ["Codeforces Round 1002 (Div. 3)", "div3"],
    ["Codeforces Round 1003 (Div. 4)", "div4"],
    ["Codeforces Round 1004 (Div. 1 + Div. 2)", "div12"],
    ["CodeTON Round 10 (Div. 1 + Div. 2, Rated, Prizes!)", "div12"],
    ["Codeforces Round 1005 (Div.1+Div.2)", "div12"],
    ["Educational Codeforces Round 180 (Rated for Div. 2)", "edu"],
    ["Codeforces Global Round 30", "global"],
    ["Good Bye 2026", "other"],
    ["Kotlin Heroes: Episode 12", "other"],
  ] as const)("%s is %s", (name, type) => {
    expect(roundTypeOf(name)).toBe(type);
  });
});
