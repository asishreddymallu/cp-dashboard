import { describe, expect, test } from "vitest";
import { attemptedAgo, upsolveDetail } from "./format";

const NOW = Date.parse("2026-12-29T10:00:00.000Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe("upsolveDetail", () => {
  test("names the round a problem came from, and says when one was opened but never submitted", () => {
    const opened = { wrongAttempts: 0, lastVerdict: null, lastAttemptAt: new Date(NOW - 2 * DAY).toISOString(), contestName: "Hello 2027" };
    expect(upsolveDetail(opened, NOW)).toBe("Hello 2027 · 2 days ago · not submitted");

    const tried = { wrongAttempts: 1, lastVerdict: "WRONG_ANSWER", lastAttemptAt: new Date(NOW - 2 * DAY).toISOString(), contestName: "Hello 2027" };
    expect(upsolveDetail(tried, NOW)).toBe("Hello 2027 · 2 days ago · wrong answer");
  });

  test("counts the wrong attempts when there were several", () => {
    const item = { wrongAttempts: 2, lastVerdict: "WRONG_ANSWER", lastAttemptAt: new Date(NOW - 3 * DAY).toISOString() };
    expect(upsolveDetail(item, NOW)).toBe("3 days ago · 2 wrong attempts");
  });

  test.each([
    ["TIME_LIMIT_EXCEEDED", "time limit exceeded"],
    ["CHALLENGED", "hacked"],
    ["SECURITY_VIOLATED", "rejected"],
  ])("says what went wrong with a single %s", (verdict, words) => {
    const item = { wrongAttempts: 1, lastVerdict: verdict, lastAttemptAt: new Date(NOW - 8 * DAY).toISOString() };
    expect(upsolveDetail(item, NOW)).toBe(`8 days ago · ${words}`);
  });

  test("never says a time in the future", () => {
    const item = { wrongAttempts: 2, lastVerdict: "WRONG_ANSWER", lastAttemptAt: new Date(NOW + HOUR).toISOString() };
    expect(upsolveDetail(item, NOW)).toBe("just now · 2 wrong attempts");
  });
});

describe("attemptedAgo", () => {
  test.each([
    [10 * 60_000, "just now"],
    [5 * HOUR, "5 h ago"],
    [DAY + HOUR, "yesterday"],
    [13 * DAY, "13 days ago"],
    [14 * DAY, "2 weeks ago"],
    [59 * DAY, "8 weeks ago"],
  ])("%i ms reads as %s", (ms, words) => {
    expect(attemptedAgo(ms)).toBe(words);
  });
});
