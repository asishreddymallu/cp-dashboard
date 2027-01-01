import { describe, expect, test } from "vitest";
import {
  formatDay,
  formatDayLabel,
  formatIstDateTime,
  formatMonthYear,
  formatShortDay,
  ISO_WEEKDAY_NAMES,
  istDay,
  istDayAt,
  istWeekStart,
  istWeekday,
  shiftDay,
} from "./date";

describe("istDayAt", () => {
  test("is that time in India on that India-time day", () => {
    expect(new Date(istDayAt("2027-01-08", 23, 59)).toISOString()).toBe("2027-01-08T18:29:00.000Z");
    expect(new Date(istDayAt("2027-01-05", 0, 0)).toISOString()).toBe("2027-01-04T18:30:00.000Z");
  });
});

describe("shiftDay", () => {
  test("moves a day forward or back across months and years", () => {
    expect(shiftDay("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftDay("2027-01-01", 7)).toBe("2027-01-08");
    expect(shiftDay("2027-03-01", -1)).toBe("2027-02-28");
  });
});

// Friday 25 December 2026, 16:00 in India (10:30 UTC).
const NOW = Date.parse("2026-12-25T10:30:00.000Z");

describe("formatIstDateTime", () => {
  test.each([
    ["2026-12-25T10:26:00Z", "25 Dec 2026, 15:56"],
    ["2026-03-04T00:05:00Z", "4 Mar 2026, 05:35"],
    ["2026-12-31T18:30:00Z", "1 Jan 2027, 00:00"],
  ])("shows %s in India time as %j", (iso, text) => {
    expect(formatIstDateTime(Date.parse(iso))).toBe(text);
  });
});

describe("istDay", () => {
  test("gives the date in India, 5 h 30 min ahead of UTC", () => {
    expect(istDay(Date.parse("2026-12-24T18:29:59.999Z"))).toBe("2026-12-24");
    expect(istDay(Date.parse("2026-12-24T18:30:00.000Z"))).toBe("2026-12-25");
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

describe("formatDay", () => {
  test.each([
    ["2026-05-12", "Tue 12 May 2026"],
    ["2026-12-27", "Sun 27 Dec 2026"],
    ["2028-02-29", "Tue 29 Feb 2028"],
  ])("writes %s as %s", (day, text) => {
    expect(formatDay(day)).toBe(text);
  });
});

describe("formatMonthYear", () => {
  test("names the month and year in India", () => {
    expect(formatMonthYear(Date.parse("2024-06-11T17:00:00Z"))).toBe("Jun 2024");
  });

  test("turns the month at midnight in India, while UTC is still on the 30th", () => {
    expect(formatMonthYear(Date.parse("2024-06-30T18:29:59Z"))).toBe("Jun 2024");
    expect(formatMonthYear(Date.parse("2024-06-30T18:30:00Z"))).toBe("Jul 2024");
  });
});

describe("formatDayLabel", () => {
  test("names the weekday, day and month, like the Today mockup", () => {
    expect(formatDayLabel(new Date("2026-12-24T09:00:00Z"))).toBe("Thursday, 24 December");
  });

  test("follows India time, not the server's: 23:59:59 IST is still the 24th", () => {
    expect(formatDayLabel(new Date("2026-12-24T18:29:59Z"))).toBe("Thursday, 24 December");
  });

  test("and at midnight IST it is already the 25th", () => {
    expect(formatDayLabel(new Date("2026-12-24T18:30:00Z"))).toBe("Friday, 25 December");
  });
});

describe("istWeekday", () => {
  test("counts ISO weekdays, Monday 1 to Sunday 7, as Postgres's isodow does", () => {
    expect(istWeekday("2027-01-04")).toBe(1);
    expect(istWeekday("2027-01-09")).toBe(6);
    expect(istWeekday("2027-01-10")).toBe(7);
  });

  test("goes by the India day: 19:00 UTC on Sunday 3 Jan is already Monday in India", () => {
    expect(istWeekday(istDay(Date.parse("2027-01-03T19:00:00Z")))).toBe(1);
  });

  test("names weekday n at n - 1", () => {
    expect(ISO_WEEKDAY_NAMES[istWeekday("2027-01-04") - 1]).toBe("Monday");
    expect(ISO_WEEKDAY_NAMES[istWeekday("2027-01-10") - 1]).toBe("Sunday");
  });
});

describe("formatShortDay", () => {
  test("gives the weekday, date and month without the year", () => {
    expect(formatShortDay("2026-12-30")).toBe("Wed 30 Dec");
    expect(formatShortDay("2027-01-04")).toBe("Mon 4 Jan");
  });
});
