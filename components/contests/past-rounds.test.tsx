import { describe, expect, test, vi } from "vitest";
import type { StandingsTable } from "@/lib/contests/live-protocol";
import type { PastRound } from "@/lib/contests/rounds";
import { renderHtml, textOf, visibleTextOf } from "@/test/render";
import { LastRoundCard, RecentRoundsCard, RoundOutcome } from "./past-rounds";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

// 15:30 IST on Thu 7 Jan 2027.
const NOW = Date.parse("2027-01-07T10:00:00.000Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// Hello 2027: Tue 5 Jan, 20:05 IST, for 2 h 30 min.
const START = Date.parse("2027-01-05T14:35:00.000Z");

function round(overrides: Partial<PastRound> = {}): PastRound {
  return {
    contestId: "2306",
    name: "Hello 2027",
    kind: "CF",
    startAt: START,
    endAt: START + 2.5 * HOUR,
    phase: "FINISHED",
    submitted: true,
    standingsRank: 812,
    ratedRank: 812,
    solved: 3,
    rating: { old: 1650, new: 1695 },
    ...overrides,
  };
}

const outcome = (r: PastRound, now = NOW) => textOf(renderHtml(<RoundOutcome round={r} now={now} />));

const TABLE: StandingsTable = {
  problems: ["A"],
  lines: [
    {
      handles: ["Asish_Uchiha"],
      rank: 812,
      points: 496,
      penalty: 0,
      yours: true,
      rating: 1650,
      cells: [{ points: 496, rejected: 0, preliminary: false, time: 240 }],
    },
  ],
  fetchedAt: new Date(START + 4 * HOUR).toISOString(),
  final: true,
  settled: true,
  error: null,
  friendsFrom: "api",
};

describe("RoundOutcome", () => {
  test("gives the rank, what you solved and the rating change", () => {
    expect(outcome(round())).toBe("Rank 812 · 3 solved · 1650 → 1695 (+45)");
  });

  test("puts your place in the standings first, and the rank you were rated at beside the rating change when they differ", () => {
    // Good Bye 2026: 698 people ahead at rating time are no longer in the standings.
    const good = round({ standingsRank: 3876, ratedRank: 4574, rating: { old: 1493, new: 1470 } });

    expect(outcome(good)).toBe("Rank 3876 · 3 solved · 1493 → 1470 (−23) · rated at rank 4574");
  });

  test("calls it the rated rank, never just the rank, when no standings were read", () => {
    const rated = round({ standingsRank: null, ratedRank: 4574, rating: { old: 1493, new: 1470 } });

    expect(outcome(rated)).toBe("Rated rank 4574 · 3 solved · 1493 → 1470 (−23)");
  });

  test("gives the standings rank alone while the rating change isn't out", () => {
    expect(outcome(round({ ratedRank: null, rating: null }))).toBe(
      "Rank 812 · 3 solved · rating change not published yet",
    );
  });

  test("signs a rating drop with a minus, in the bad colour, not by colour alone", () => {
    const html = renderHtml(<RoundOutcome round={round({ rating: { old: 1650, new: 1630 } })} now={NOW} />);

    expect(textOf(html)).toBe("Rank 812 · 3 solved · 1650 → 1630 (−20)");
    expect(html).toContain('<span class="text-bad">(−20)</span>');
  });

  test("says when the rating change isn't out yet, and calls it unrated after 3 days", () => {
    expect(outcome(round({ rating: null }))).toBe("Rank 812 · 3 solved · rating change not published yet");
    expect(outcome(round({ rating: null }), START + 6 * DAY)).toBe("Rank 812 · 3 solved · unrated");
  });

  test("says the solves are on pretests during the system tests", () => {
    expect(outcome(round({ phase: "SYSTEM_TEST", rating: null }))).toBe(
      "Rank 812 · 3 solved on pretests · system testing",
    );
  });

  test("leaves the rank out when it isn't known, and says when you only registered", () => {
    expect(outcome(round({ standingsRank: null, ratedRank: null, rating: null, solved: 0 }))).toBe(
      "0 solved · rating change not published yet",
    );
    expect(outcome(round({ submitted: false }))).toBe("Registered, didn't submit: unrated");
  });
});

describe("LastRoundCard", () => {
  test("shows how the round went, the final friends table and the way into its view", () => {
    const html = renderHtml(<LastRoundCard round={round()} standings={TABLE} kind="CF" now={NOW} />);

    expect(visibleTextOf(html)).toContain("Last roundTue 5 Jan, 20:05Hello 2027Rank 812 · 3 solved · 1650 → 1695 (+45)Open contest view");
    expect(textOf(html)).toContain("Final standings, read");
    expect(html).toContain('href="/contests/2306"');
  });

  test("says the final standings aren't read yet, and how they come", () => {
    const html = renderHtml(<LastRoundCard round={round()} standings={null} kind="CF" now={NOW} />);

    expect(textOf(html)).toContain(
      "The final standings aren't read yet: open the contest view to read them now, or the next sync brings them.",
    );
  });
});

describe("RecentRoundsCard", () => {
  test("lists your rounds, each with how it went and its contest view", () => {
    const rounds = [round(), round({ contestId: "2301", name: "Good Bye 2026", startAt: START - 7 * DAY, rating: null })];
    const html = renderHtml(<RecentRoundsCard load={{ ok: true, rounds }} now={NOW} />);

    expect(visibleTextOf(html)).toContain("CFHello 2027Rank 812 · 3 solved · 1650 → 1695 (+45)Tue 5 Jan, 20:05Open");
    expect(textOf(html)).toContain("Good Bye 2026");
    expect(html).toContain('href="/contests/2301"');
  });

  test("says when you have no past rounds, and why it couldn't read them", () => {
    const empty = textOf(renderHtml(<RecentRoundsCard load={{ ok: true, rounds: [] }} now={NOW} />));
    const failed = renderHtml(<RecentRoundsCard load={{ ok: false, error: "Couldn't read your past rounds: timeout" }} now={NOW} />);

    expect(empty).toContain("Rounds you register for or submit to show here once they end.");
    expect(failed).toContain('role="alert"');
    expect(textOf(failed)).toContain("Couldn't read your past rounds: timeout");
  });
});
