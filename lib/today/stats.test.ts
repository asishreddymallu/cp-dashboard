import { describe, expect, test } from "vitest";
import {
  currentStreak,
  formatRatingChange,
  formatStreak,
  formatSyncedAgo,
  formatSyncedAt,
  istDay,
  istWeekStart,
} from "./stats";

// Friday 25 December 2026, 16:00 in India (10:30 UTC).
const NOW = Date.parse("2026-12-25T10:30:00.000Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe("istDay", () => {
  test("gives the date in India, 5 h 30 min ahead of UTC", () => {
    expect(istDay(Date.parse("2026-12-24T18:29:59.999Z"))).toBe("2026-12-24");
    expect(istDay(Date.parse("2026-12-24T18:30:00.000Z"))).toBe("2026-12-25");
  });
});

describe("currentStreak", () => {
  test("counts consecutive days with an Accepted, back from today", () => {
    expect(currentStreak(["2026-12-25", "2026-12-24", "2026-12-23", "2026-12-20"], NOW)).toBe(3);
  });

  test("counts back from yesterday while today has no Accepted yet", () => {
    expect(currentStreak(["2026-12-24", "2026-12-23"], NOW)).toBe(2);
  });

  test("is 0 once a whole day went by without one", () => {
    expect(currentStreak(["2026-12-23", "2026-12-22"], NOW)).toBe(0);
  });

  test("is 0 with no Accepted at all", () => {
    expect(currentStreak([], NOW)).toBe(0);
  });

  test("doesn't mind the order or repeats", () => {
    expect(currentStreak(["2026-12-24", "2026-12-25", "2026-12-25"], NOW)).toBe(2);
  });

  test("runs across the end of a month and a year", () => {
    const newYearsDay = Date.parse("2027-01-01T06:00:00.000Z");

    expect(currentStreak(["2027-01-01", "2026-12-31", "2026-12-30", "2026-12-29"], newYearsDay)).toBe(4);
  });

  test("goes by India's date, not UTC's", () => {
    // 00:15 on 26 December in India, still the 25th in UTC.
    const justAfterMidnight = Date.parse("2026-12-25T18:45:00.000Z");

    expect(currentStreak(["2026-12-26"], justAfterMidnight)).toBe(1);
  });
});

describe("istWeekStart", () => {
  test("is Monday 00:00 in India, as an instant", () => {
    expect(istWeekStart(NOW).toISOString()).toBe("2026-12-20T18:30:00.000Z");
  });

  test("is that midnight all through Monday", () => {
    expect(istWeekStart(Date.parse("2026-12-21T04:00:00.000Z")).toISOString()).toBe(
      "2026-12-20T18:30:00.000Z",
    );
  });

  test("keeps last week until Sunday ends in India", () => {
    // 23:59 on Sunday 27 December in India.
    expect(istWeekStart(Date.parse("2026-12-27T18:29:00.000Z")).toISOString()).toBe(
      "2026-12-20T18:30:00.000Z",
    );
  });

  test("starts the new week at Monday midnight in India, while UTC is still on Sunday", () => {
    expect(istWeekStart(Date.parse("2026-12-27T18:30:00.000Z")).toISOString()).toBe(
      "2026-12-27T18:30:00.000Z",
    );
  });
});

describe("formatRatingChange", () => {
  test.each([
    [38, "+38"],
    [-86, "\u221286"],
    [0, "±0"],
  ])("writes %i as %s, with a true minus sign", (change, text) => {
    expect(formatRatingChange(change)).toBe(text);
  });
});

describe("formatStreak", () => {
  test.each([
    [0, "0 days"],
    [1, "1 day"],
    [6, "6 days"],
  ])("writes %i as %s", (days, text) => {
    expect(formatStreak(days)).toBe(text);
  });
});

describe("formatSyncedAgo", () => {
  test("says so when nothing has synced yet", () => {
    expect(formatSyncedAgo(null, NOW)).toBe("Not synced yet");
  });

  test.each([
    [0, "Last synced just now"],
    [59 * 1000, "Last synced just now"],
    [MINUTE, "Last synced 1 min ago"],
    [59 * MINUTE + 59 * 1000, "Last synced 59 min ago"],
    [HOUR, "Last synced 1 h ago"],
    [DAY - 1, "Last synced 23 h ago"],
    [DAY, "Last synced 1 day ago"],
    [3 * DAY + 5 * HOUR, "Last synced 3 days ago"],
    // A server clock a little ahead of the browser's.
    [-5000, "Last synced just now"],
  ])("%i ms later reads %s", (elapsed, text) => {
    expect(formatSyncedAgo(new Date(NOW - elapsed).toISOString(), NOW)).toBe(text);
  });

  test("reads Postgres' own timestamp format", () => {
    expect(formatSyncedAgo("2026-12-25T10:20:00+00:00", NOW)).toBe("Last synced 10 min ago");
  });

  test("treats an unreadable time as never synced", () => {
    expect(formatSyncedAgo("yesterday-ish", NOW)).toBe("Not synced yet");
  });
});

describe("formatSyncedAt", () => {
  test("gives the full time in India, 24-hour like the rest of the app", () => {
    expect(formatSyncedAt("2026-12-25T10:26:00+00:00")).toBe("25 Dec 2026, 15:56 IST");
  });

  test("pads hours and minutes to two digits", () => {
    expect(formatSyncedAt("2026-03-04T00:05:00Z")).toBe("4 Mar 2026, 05:35 IST");
  });

  test("moves to India's next day, month and year from 18:30 UTC", () => {
    expect(formatSyncedAt("2026-12-31T18:30:00Z")).toBe("1 Jan 2027, 00:00 IST");
  });

  test("has nothing to add before the first sync or for an unreadable time", () => {
    expect(formatSyncedAt(null)).toBeNull();
    expect(formatSyncedAt("yesterday-ish")).toBeNull();
  });
});
