import { describe, expect, it } from "vitest";
import {
  contestEnd,
  contestFacts,
  contestState,
  contestUrl,
  divisionOf,
  formatCountdown,
  formatDuration,
  formatStart,
  registerUrl,
  registrationNote,
} from "./format";

// 19:30 IST on Tue 29 Dec 2026.
const NOW = Date.parse("2026-12-29T14:00:00.000Z");
const HOUR = 3_600_000;

describe("contestState", () => {
  const round = { startAt: NOW + HOUR, durationS: 7200 };

  it("is upcoming before the start, running until the end, over after", () => {
    expect(contestState(round, NOW)).toBe("upcoming");
    expect(contestState(round, NOW + HOUR)).toBe("running");
    expect(contestState(round, contestEnd(round) - 1)).toBe("running");
    expect(contestState(round, contestEnd(round))).toBe("over");
  });
});

describe("formatStart", () => {
  it.each([
    ["2026-12-29T14:35:00.000Z", "Today, 20:05"],
    ["2026-12-30T14:35:00.000Z", "Tomorrow, 20:05"],
    ["2026-12-28T14:35:00.000Z", "Yesterday, 20:05"],
    ["2027-01-05T14:35:00.000Z", "Tue 5 Jan, 20:05"],
    // 00:30 IST the next day is tomorrow in India, though still the 29th in UTC.
    ["2026-12-29T19:00:00.000Z", "Tomorrow, 00:30"],
  ])("%s reads %s", (start, words) => {
    expect(formatStart(Date.parse(start), NOW)).toBe(words);
  });
});

describe("formatDuration", () => {
  it.each([
    [7200, "2 h"],
    [8100, "2 h 15 min"],
    [2700, "45 min"],
    [10800, "3 h"],
  ])("%i s reads %s", (seconds, words) => {
    expect(formatDuration(seconds)).toBe(words);
  });
});

describe("formatCountdown", () => {
  it.each([
    [HOUR + 42 * 60_000 + 10_000, "01:42:10"],
    [59_999, "00:00:59"],
    [2 * 24 * HOUR + 4 * HOUR + 30 * 60_000, "2 d 04 h"],
    [-5_000, "00:00:00"],
  ])("%i ms reads %s", (ms, words) => {
    expect(formatCountdown(ms)).toBe(words);
  });
});

describe("contest names and facts", () => {
  it.each([
    ["Codeforces Round 1144 (Div. 2)", "Div. 2"],
    ["Codeforces Round 999 (Div. 1 + Div. 2)", "Div. 1 + Div. 2"],
    ["Codeforces Round 1143 (Div.3)", "Div. 3"],
    ["Good Bye 2026", null],
    ["Educational Codeforces Round 190 (Rated for Div. 2)", null],
  ])("%s is %s", (name, division) => {
    expect(divisionOf(name)).toBe(division);
  });

  it("names the division, the rules and the length, leaving out what's unknown", () => {
    expect(contestFacts("Codeforces Round (Div. 2)", "CF", 7200)).toBe("Div. 2 · CF rules · 2 h");
    expect(contestFacts("Good Bye 2026", null, 10800)).toBe("3 h");
  });

  it("words what's known of your registration", () => {
    expect(registrationNote(true)).toBe("You're registered");
    expect(registrationNote(false)).toBe("You aren't registered yet");
    expect(registrationNote(null)).toBe("Registration not checked");
  });

  it("links Codeforces' registration and contest pages", () => {
    expect(registerUrl("2301")).toBe("https://codeforces.com/contestRegistration/2301");
    expect(contestUrl("2301")).toBe("https://codeforces.com/contest/2301");
  });
});
