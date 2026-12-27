import { describe, expect, test } from "vitest";
import { activityLevel, activityStart, buildActivity, moveDay } from "./activity";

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
