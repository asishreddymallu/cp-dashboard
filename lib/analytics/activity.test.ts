import { describe, expect, test } from "vitest";
import {
  ACTIVITY_LEVELS,
  ACTIVITY_WEEKDAYS,
  ACTIVITY_WEEKS,
  activityLevel,
  activityStart,
  buildActivity,
  describeDay,
  findDay,
  levelRange,
  monthColumns,
  moveDay,
} from "./activity";

// Friday 25 December 2026, 16:00 in India.
const NOW = Date.parse("2026-12-25T10:30:00.000Z");

describe("activityLevel", () => {
  test.each([
    [0, 0],
    [1, 1],
    [2, 2],
    [3, 2],
    [4, 3],
    [5, 3],
    [6, 4],
    [40, 4],
  ] as const)("%s accepted is level %s", (accepted, level) => {
    expect(activityLevel(accepted)).toBe(level);
  });
});

describe("activityStart", () => {
  test("is the Monday 52 weeks before this week's, in India time", () => {
    expect(activityStart(NOW)).toBe("2025-12-22");
  });

  test("moves on at midnight in India on Monday, not at midnight UTC", () => {
    // Monday 21 December 2026, 00:00 in India.
    expect(activityStart(Date.parse("2026-12-20T18:30:00.000Z"))).toBe("2025-12-22");
    // A millisecond earlier it's still Sunday there.
    expect(activityStart(Date.parse("2026-12-20T18:29:59.999Z"))).toBe("2025-12-15");
  });
});

describe("buildActivity", () => {
  const ROWS = [
    { day: "2025-12-21", accepted: 4 },
    { day: "2025-12-22", accepted: 1 },
    { day: "2026-05-12", accepted: 9 },
    { day: "2026-08-03", accepted: 9 },
    { day: "2026-12-24", accepted: 3 },
    { day: "2026-12-25", accepted: 5 },
    { day: "2026-12-26", accepted: 2 },
  ];

  test("has every day from the first Monday to today, in order", () => {
    const { days } = buildActivity(ROWS, NOW);

    // 52 full weeks, then Monday to Friday.
    expect(days).toHaveLength(52 * 7 + 5);
    expect(days[0]?.day).toBe("2025-12-22");
    expect(days[7]?.day).toBe("2025-12-29");
    expect(days.at(-1)?.day).toBe("2026-12-25");
  });

  test("gives each day its count and shade, and days without a row nothing", () => {
    const { days } = buildActivity(ROWS, NOW);
    const on = (day: string) => days.find((entry) => entry.day === day);

    expect(on("2025-12-22")).toEqual({ day: "2025-12-22", accepted: 1, level: 1 });
    expect(on("2026-05-12")).toEqual({ day: "2026-05-12", accepted: 9, level: 4 });
    expect(on("2026-12-24")).toEqual({ day: "2026-12-24", accepted: 3, level: 2 });
    expect(on("2026-12-23")).toEqual({ day: "2026-12-23", accepted: 0, level: 0 });
  });

  test("ignores days before the first Monday and after today", () => {
    const activity = buildActivity(ROWS, NOW);

    expect(activity.days.some(({ day }) => day === "2025-12-21" || day === "2026-12-26")).toBe(false);
    expect(activity.total).toBe(1 + 9 + 9 + 3 + 5);
    expect(activity.activeDays).toBe(5);
  });

  test("names the busiest day, the latest one if two tie", () => {
    expect(buildActivity(ROWS, NOW).busiest).toEqual({ day: "2026-08-03", accepted: 9, level: 4 });
  });

  test("labels each month at the week holding its 1st", () => {
    const { months } = buildActivity(ROWS, NOW);

    expect(months.map(({ label }) => label)).toEqual([
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ]);
    // 1 January 2026 is a Thursday in the second week; 1 December in week 50.
    expect(months[0]).toEqual({ week: 1, label: "Jan" });
    expect(months.at(-1)).toEqual({ week: 49, label: "Dec" });
  });

  test("has nothing busy before the first Accepted", () => {
    const activity = buildActivity([], NOW);

    expect(activity.total).toBe(0);
    expect(activity.activeDays).toBe(0);
    expect(activity.busiest).toBeNull();
    expect(activity.days.every(({ level }) => level === 0)).toBe(true);
  });
});

describe("moveDay", () => {
  // 52 full weeks and Monday to Friday of the 53rd: days 0 to 368.
  const LAST = 368;

  test.each([
    ["ArrowDown", 0, 1],
    ["ArrowDown", 6, 6],
    ["ArrowUp", 7, 7],
    ["ArrowUp", 8, 7],
    ["ArrowRight", 0, 7],
    ["ArrowLeft", 7, 0],
    ["ArrowLeft", 3, 3],
    ["ArrowRight", 362, 362],
    ["ArrowDown", LAST, LAST],
    ["Home", 200, 0],
    ["End", 200, LAST],
  ] as const)("weeks across: %s from day %s goes to day %s", (key, from, to) => {
    expect(moveDay(from, key, LAST, false)).toBe(to);
  });

  test.each([
    ["ArrowRight", 0, 1],
    ["ArrowRight", 6, 6],
    ["ArrowLeft", 7, 7],
    ["ArrowDown", 0, 7],
    ["ArrowUp", 7, 0],
    ["ArrowUp", 3, 3],
    ["ArrowDown", 362, 362],
  ] as const)("weeks down: %s from day %s goes to day %s", (key, from, to) => {
    expect(moveDay(from, key, LAST, true)).toBe(to);
  });

  test("leaves other keys alone", () => {
    expect(moveDay(10, "Enter", LAST, false)).toBeNull();
    expect(moveDay(10, "Tab", LAST, true)).toBeNull();
  });
});

describe("levelRange", () => {
  test("names the accepted counts behind each shade, for the legend", () => {
    expect(ACTIVITY_LEVELS.map(levelRange)).toEqual(["0", "1", "2–3", "4–5", "6+"]);
  });

  test("matches activityLevel at both ends of every range", () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(activityLevel)).toEqual([0, 1, 2, 2, 3, 3, 4]);
  });
});

describe("ACTIVITY_WEEKDAYS", () => {
  test("runs Monday first, like the heatmap's weeks", () => {
    expect(ACTIVITY_WEEKDAYS).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  });
});

describe("describeDay", () => {
  test("names the day and what was accepted on it", () => {
    expect(describeDay({ day: "2026-05-12", accepted: 9, level: 4 }, false)).toBe(
      "Tue 12 May 2026: 9 accepted",
    );
    expect(describeDay({ day: "2026-05-13", accepted: 0, level: 0 }, false)).toBe(
      "Wed 13 May 2026: 0 accepted",
    );
  });

  test("says which day is today", () => {
    expect(describeDay({ day: "2026-12-25", accepted: 5, level: 3 }, true)).toBe(
      "Fri 25 Dec 2026, today: 5 accepted",
    );
  });
});

describe("monthColumns", () => {
  test("spans each month's label over its weeks, after a blank for the weeks before the first", () => {
    const { months } = buildActivity([], NOW);

    const columns = monthColumns(months, ACTIVITY_WEEKS);

    expect(columns).toEqual([
      { label: "", span: 1 },
      { label: "Jan", span: 4 },
      { label: "Feb", span: 4 },
      { label: "Mar", span: 5 },
      { label: "Apr", span: 4 },
      { label: "May", span: 5 },
      { label: "Jun", span: 4 },
      { label: "Jul", span: 4 },
      { label: "Aug", span: 5 },
      { label: "Sep", span: 4 },
      { label: "Oct", span: 4 },
      { label: "Nov", span: 5 },
      { label: "Dec", span: 4 },
    ]);
    expect(columns.reduce((weeks, { span }) => weeks + span, 0)).toBe(ACTIVITY_WEEKS);
  });

  test("starts with the first month when it begins in the first week", () => {
    const columns = monthColumns([{ week: 0, label: "Jan" }, { week: 5, label: "Feb" }], 9);

    expect(columns).toEqual([
      { label: "Jan", span: 5 },
      { label: "Feb", span: 4 },
    ]);
  });

  test("leaves a label out where its month has only one week to show it in", () => {
    const columns = monthColumns([{ week: 1, label: "Nov" }, { week: 5, label: "Dec" }], 6);

    expect(columns).toEqual([
      { label: "", span: 1 },
      { label: "Nov", span: 4 },
      { label: "", span: 1 },
    ]);
  });

  test("is one blank span without any months", () => {
    expect(monthColumns([], 3)).toEqual([{ label: "", span: 3 }]);
  });
});

describe("findDay", () => {
  const { days } = buildActivity([], NOW);

  test("finds a day by its date, wherever the weeks start", () => {
    expect(findDay(days, "2026-12-25")).toBe(days.length - 1);
    expect(findDay(days, "2025-12-22")).toBe(0);
    expect(findDay(days, "2026-05-12")).toBe(days.findIndex(({ day }) => day === "2026-05-12"));
  });

  test("finds nothing for a date outside the weeks shown, or no date", () => {
    expect(findDay(days, "2025-12-21")).toBeNull();
    expect(findDay(days, "2026-12-26")).toBeNull();
    expect(findDay(days, null)).toBeNull();
  });
});
