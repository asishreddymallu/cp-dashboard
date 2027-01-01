import { describe, expect, test } from "vitest";
import { contestTimeLine, plannerContest, type ContestFacts } from "./contests";

const NOW = Date.parse("2027-01-06T12:00:00+05:30");
const round = (overrides: Partial<ContestFacts> = {}): ContestFacts => ({
  contestId: "2091",
  name: "Codeforces Round 1001 (Div. 2)",
  startAt: Date.parse("2027-01-09T20:05:00+05:30"),
  durationS: 7200,
  registered: null,
  ...overrides,
});
const ON = new Set(["div2", "div3", "div4", "div12", "edu", "global", "other"] as const);

describe("plannerContest: is a round in the Planner, and why", () => {
  test("a type that's switched on is in, in words", () => {
    expect(plannerContest(round(), "auto", ON)).toMatchObject({
      roundType: "div2",
      endAt: Date.parse("2027-01-09T22:05:00+05:30"),
      decision: "auto",
      inPlanner: true,
      reason: "Div. 2 rounds are in by default",
    });
  });

  test("pure Div. 1 is out unless you switch it on", () => {
    expect(plannerContest(round({ name: "Codeforces Round 1001 (Div. 1)" }), "auto", ON)).toMatchObject({
      inPlanner: false,
      reason: "Div. 1 rounds aren't in by default",
    });
    expect(plannerContest(round({ name: "Codeforces Round 1001 (Div. 1)" }), "auto", new Set(["div1"] as const)).inPlanner).toBe(true);
  });

  test("registered is in, whatever its type", () => {
    expect(plannerContest(round({ name: "Codeforces Round 1001 (Div. 1)", registered: true }), "auto", ON)).toMatchObject({
      inPlanner: true,
      reason: "You're registered",
    });
  });

  test("your word comes first: skip beats registered, include beats the type", () => {
    expect(plannerContest(round({ registered: true }), "skip", ON)).toMatchObject({ inPlanner: false, reason: "Skipped by you" });
    expect(plannerContest(round({ name: "Codeforces Round 1001 (Div. 1)" }), "include", ON)).toMatchObject({
      inPlanner: true,
      reason: "Included by you",
    });
  });

  test("names the others and the combined rounds as rounds", () => {
    expect(plannerContest(round({ name: "Good Bye 2026" }), "auto", ON).reason).toBe("Other rounds are in by default");
    expect(plannerContest(round({ name: "Codeforces Round 1004 (Div. 1 + Div. 2)" }), "auto", ON).reason).toBe(
      "Div. 1 + Div. 2 rounds are in by default",
    );
  });
});

describe("contestTimeLine: when a round runs, in India time", () => {
  test("upcoming: its start and end", () => {
    expect(contestTimeLine(plannerContest(round(), "auto", ON), NOW)).toBe("Sat 9 Jan, 20:05–22:05");
  });

  test("tomorrow and today read so", () => {
    expect(contestTimeLine(plannerContest(round({ startAt: Date.parse("2027-01-07T20:05:00+05:30") }), "auto", ON), NOW)).toBe(
      "Tomorrow, 20:05–22:05",
    );
  });

  test("running: when it ends", () => {
    const running = plannerContest(round({ startAt: Date.parse("2027-01-06T11:05:00+05:30") }), "auto", ON);
    expect(contestTimeLine(running, NOW)).toBe("Running, ends 13:05");
  });

  test("a round past midnight says the day it ends", () => {
    const late = plannerContest(round({ startAt: Date.parse("2027-01-09T23:35:00+05:30"), durationS: 9000 }), "auto", ON);
    expect(contestTimeLine(late, NOW)).toBe("Sat 9 Jan, 23:35–02:05 (Sun)");
  });
});
