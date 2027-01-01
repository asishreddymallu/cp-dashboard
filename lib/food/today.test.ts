import { describe, expect, it } from "vitest";
import type { DayChecks, FoodPlan } from "./model";
import { checkDay, dayProgress, inCheckWindow, mealsFor, targetsFor } from "./today";

const PLAN: FoodPlan = {
  meals: [
    { weekday: 1, meal: "dinner", plan: "Roti and sabzi" },
    { weekday: 1, meal: "breakfast", plan: "Poha and chai" },
    { weekday: 2, meal: "lunch", plan: "Rajma chawal" },
  ],
  times: [{ meal: "breakfast", usualTime: "08:00" }],
  targets: [
    { id: "protein", label: "100 g protein", position: 2, archivedAt: null },
    { id: "water", label: "8 glasses of water", position: 1, archivedAt: null },
    { id: "old", label: "No sugar", position: 3, archivedAt: 5 },
  ],
};
const NONE: DayChecks = { meals: [], targetIds: [] };

describe("the check window", () => {
  it("is today and yesterday", () => {
    expect(inCheckWindow("2027-01-04", "2027-01-04")).toBe(true);
    expect(inCheckWindow("2027-01-03", "2027-01-04")).toBe(true);
    expect(inCheckWindow("2027-01-02", "2027-01-04")).toBe(false);
    expect(inCheckWindow("2027-01-05", "2027-01-04")).toBe(false);
  });

  it("takes ?day= only for yesterday", () => {
    expect(checkDay("2027-01-03", "2027-01-04")).toBe("2027-01-03");
    for (const value of [undefined, "2027-01-02", "2027-01-05", "nope"]) expect(checkDay(value, "2027-01-04")).toBe("2027-01-04");
  });
});

describe("mealsFor", () => {
  it("lists Monday's planned meals in meal order, with usual times and no checks yet", () => {
    expect(mealsFor("2027-01-04", PLAN, NONE)).toEqual([
      { meal: "breakfast", name: "Breakfast", plan: "Poha and chai", usualTime: "08:00", status: null },
      { meal: "dinner", name: "Dinner", plan: "Roti and sabzi", usualTime: null, status: null },
    ]);
  });

  it("shows a check's state and what the plan said then, and keeps a checked meal the plan dropped", () => {
    const checks: DayChecks = {
      meals: [
        { meal: "breakfast", status: "done", plan: "Upma" },
        { meal: "snacks", status: "skipped", plan: null },
      ],
      targetIds: [],
    };
    expect(mealsFor("2027-01-04", PLAN, checks).map((row) => [row.meal, row.plan, row.status])).toEqual([
      ["breakfast", "Upma", "done"],
      ["snacks", null, "skipped"],
      ["dinner", "Roti and sabzi", null],
    ]);
  });

  it("has nothing for a day with no plan and no checks", () => {
    expect(mealsFor("2027-01-10", PLAN, NONE)).toEqual([]);
  });
});

describe("targetsFor and dayProgress", () => {
  it("lists the active targets in order, ticked or not", () => {
    const rows = targetsFor(PLAN, { meals: [], targetIds: ["protein", "old"] });
    expect(rows.map((row) => [row.target.label, row.done])).toEqual([
      ["8 glasses of water", false],
      ["100 g protein", true],
    ]);
  });

  it("says how the day is going, and nothing when there's nothing to check", () => {
    const meals = mealsFor("2027-01-04", PLAN, { meals: [{ meal: "breakfast", status: "done", plan: null }], targetIds: [] });
    const targets = targetsFor(PLAN, { meals: [], targetIds: ["water"] });
    expect(dayProgress(meals, targets)).toBe("1 of 2 meals · 1 of 2 targets");
    expect(dayProgress(meals.slice(0, 1), [])).toBe("1 of 1 meal");
    expect(dayProgress([], targets.slice(0, 1))).toBe("1 of 1 target");
    expect(dayProgress([], [])).toBeNull();
  });
});
