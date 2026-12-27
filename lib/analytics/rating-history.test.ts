import { describe, expect, test } from "vitest";
import { DAY_MS } from "@/lib/date";
import { buildRatingHistory, monthTicks, type RatingChangeRow } from "./rating-history";

function change(
  contestId: string,
  ratedAt: string,
  oldRating: number,
  newRating: number,
  rank = 1000,
): RatingChangeRow {
  return {
    contest_id: contestId,
    contest_name: `Codeforces Round ${contestId}`,
    rank,
    old_rating: oldRating,
    new_rating: newRating,
    rated_at: ratedAt,
  };
}

// Out of order on purpose: the history sorts by time.
const ROWS = [
  change("2105", "2026-05-12T20:00:00+00:00", 1579, 1493, 4012),
  change("2000", "2025-03-02T17:05:00+00:00", 0, 380, 5123),
  change("2100", "2026-05-12T17:05:00+00:00", 1450, 1579, 1204),
  change("2010", "2025-04-10T15:00:00+00:00", 380, 750, 3001),
];

describe("buildRatingHistory", () => {
  test("is null before the first rated contest", () => {
    expect(buildRatingHistory([])).toBeNull();
  });

  test("has a point per contest in time order, with its change, place, rank and India-time day", () => {
    const history = buildRatingHistory(ROWS);

    expect(history?.points.map(({ contestId }) => contestId)).toEqual(["2000", "2010", "2100", "2105"]);
    expect(history?.points[2]).toEqual({
      at: Date.parse("2026-05-12T17:05:00Z"),
      day: "Tue 12 May 2026",
      rating: 1579,
      change: 129,
      place: 1204,
      contestId: "2100",
      contestName: "Codeforces Round 2100",
      band: "specialist",
      rankTitle: "Specialist",
    });
    // 01:30 on 13 May in India.
    expect(history?.points[3]).toMatchObject({ day: "Wed 13 May 2026", change: -86 });
    expect(history?.points[0]).toMatchObject({ band: "newbie", rankTitle: "Newbie" });
  });

  test("pads the rating axis by 100 to the nearest 100, never below 0", () => {
    expect(buildRatingHistory(ROWS)?.domain).toEqual([200, 1700]);
    expect(buildRatingHistory([change("1", "2026-01-01T00:00:00Z", 1300, 1200)])?.domain).toEqual([
      1100, 1300,
    ]);
    expect(buildRatingHistory([change("1", "2026-01-01T00:00:00Z", 0, 50)])?.domain).toEqual([0, 200]);
  });

  test("shades each colour band the axis reaches, cut to the axis", () => {
    expect(buildRatingHistory(ROWS)?.areas).toEqual([
      { band: "newbie", from: 200, to: 1200 },
      { band: "pupil", from: 1200, to: 1400 },
      { band: "specialist", from: 1400, to: 1600 },
      { band: "expert", from: 1600, to: 1700 },
    ]);
  });

  test("ticks the rating axis where the bands change, like Codeforces' own graph", () => {
    expect(buildRatingHistory(ROWS)?.ticks).toEqual([1200, 1400, 1600]);
  });

  test("ticks the axis ends too when fewer than two band changes fit", () => {
    const newbie = [change("1", "2026-01-01T00:00:00Z", 0, 300), change("2", "2026-02-01T00:00:00Z", 300, 900)];
    const pupil = [change("1", "2026-01-01T00:00:00Z", 1100, 1200), change("2", "2026-02-01T00:00:00Z", 1200, 1300)];

    expect(buildRatingHistory(newbie)?.ticks).toEqual([200, 1000]);
    expect(buildRatingHistory(pupil)?.ticks).toEqual([1100, 1200, 1400]);
  });

  test("names the current rating and the first time the peak was reached", () => {
    const history = buildRatingHistory([
      ...ROWS,
      change("2110", "2026-06-01T14:35:00+00:00", 1493, 1579),
      change("2120", "2026-07-01T14:35:00+00:00", 1579, 1520),
    ]);

    expect(history?.current).toMatchObject({ contestId: "2120", rating: 1520 });
    expect(history?.peak).toMatchObject({ contestId: "2100", rating: 1579 });
  });

  test("spans the time axis from the first contest to the last", () => {
    expect(buildRatingHistory(ROWS)?.timeDomain).toEqual([
      Date.parse("2025-03-02T17:05:00Z"),
      Date.parse("2026-05-12T20:00:00Z"),
    ]);
  });

  test("gives a lone contest a month of time axis around it", () => {
    const at = Date.parse("2026-05-12T17:05:00Z");

    expect(buildRatingHistory([ROWS[2] as RatingChangeRow])?.timeDomain).toEqual([
      at - 15 * DAY_MS,
      at + 15 * DAY_MS,
    ]);
  });
});

describe("monthTicks", () => {
  const FROM = Date.parse("2025-03-02T17:05:00Z");
  const TO = Date.parse("2026-05-12T20:00:00Z");
  const at = (iso: string) => Date.parse(iso);

  test("ticks the 1st of evenly spaced months, in India time, at most maxTicks of them", () => {
    // Every 3 months: April, July, October and January.
    expect(monthTicks(FROM, TO, 6)).toEqual([
      at("2025-03-31T18:30:00Z"),
      at("2025-06-30T18:30:00Z"),
      at("2025-09-30T18:30:00Z"),
      at("2025-12-31T18:30:00Z"),
      at("2026-03-31T18:30:00Z"),
    ]);
  });

  test("spaces them further apart when fewer fit", () => {
    // Every 6 months: July and January.
    expect(monthTicks(FROM, TO, 3)).toEqual([at("2025-06-30T18:30:00Z"), at("2025-12-31T18:30:00Z")]);
  });

  test("includes a month that starts exactly at either end", () => {
    // 1 May and 1 June in India: May has 31 days.
    const start = at("2026-04-30T18:30:00Z");
    const end = start + 31 * DAY_MS;

    expect(monthTicks(start, end, 6)).toEqual([start, end]);
    expect(end).toBe(at("2026-05-31T18:30:00Z"));
  });

  test("ticks the middle when no month starts in the span", () => {
    const from = at("2026-05-02T00:00:00Z");
    const to = at("2026-05-20T00:00:00Z");

    expect(monthTicks(from, to, 6)).toEqual([(from + to) / 2]);
  });
});
