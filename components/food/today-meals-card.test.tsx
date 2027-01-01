import { describe, expect, test, vi } from "vitest";
import type { FoodPlan } from "@/lib/food/model";
import { renderHtml, textOf } from "@/test/render";
import { TodayMealsCard } from "./today-meals-card";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const reply = async () => ({ ok: true as const, id: "x" });
const ACTIONS = { checkMeal: reply, tickTarget: reply };
const PLAN: FoodPlan = {
  meals: [{ weekday: 1, meal: "lunch", plan: "Dal, rice and curd" }],
  times: [],
  targets: [{ id: "water", label: "8 glasses of water", position: 1, archivedAt: null }],
};

describe("TodayMealsCard", () => {
  test("is today's checklist, with how the day is going", () => {
    const html = renderHtml(<TodayMealsCard day="2027-01-04" plan={PLAN} checks={{ meals: [{ meal: "lunch", status: "done", plan: "Dal, rice and curd" }], targetIds: [] }} actions={ACTIONS} />);
    const text = textOf(html);
    expect(text).toContain("1 of 1 meal · 0 of 1 target");
    expect(text).toContain("LunchDal, rice and curdDoneSkipped");
    expect(text).toContain("8 glasses of water");
    expect(html).toContain('href="/food"');
  });

  test("points to the plan when there's none, or nothing for today", () => {
    expect(textOf(renderHtml(<TodayMealsCard day="2027-01-04" plan={{ meals: [], times: [], targets: [] }} checks={{ meals: [], targetIds: [] }} actions={ACTIONS} />))).toContain(
      "No meal plan yet. Plan your meals.",
    );
    expect(textOf(renderHtml(<TodayMealsCard day="2027-01-05" plan={{ ...PLAN, targets: [] }} checks={{ meals: [], targetIds: [] }} actions={ACTIONS} />))).toContain(
      "Nothing planned for today. Meal plan.",
    );
  });
});
