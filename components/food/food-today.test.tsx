import { describe, expect, test, vi } from "vitest";
import type { DayChecks, FoodPlan } from "@/lib/food/model";
import { renderHtml, spokenTextOf, textOf } from "@/test/render";
import { FoodTabs } from "./food-tabs";
import { FoodToday } from "./food-today";
import { MealTimesCard, PlanWeekCard, TargetsCard } from "./plan-cards";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }), usePathname: () => "/food" }));

const reply = async () => ({ ok: true as const, id: "x" });
const ACTIONS = { checkMeal: reply, tickTarget: reply };
const TODAY = "2027-01-04";
const EMPTY: FoodPlan = { meals: [], times: [], targets: [] };
const NONE: DayChecks = { meals: [], targetIds: [] };
const PLAN: FoodPlan = {
  meals: [
    { weekday: 1, meal: "breakfast", plan: "Poha and chai" },
    { weekday: 1, meal: "dinner", plan: "Roti and sabzi" },
    { weekday: 3, meal: "lunch", plan: "Rajma chawal" },
  ],
  times: [{ meal: "breakfast", usualTime: "08:00" }],
  targets: [
    { id: "water", label: "8 glasses of water", position: 1, archivedAt: null },
    { id: "protein", label: "100 g protein", position: 2, archivedAt: null },
    { id: "old", label: "No sugar", position: 3, archivedAt: 5 },
  ],
};

const today = (plan: FoodPlan, checks: DayChecks = NONE, day = TODAY) =>
  renderHtml(<FoodToday today={TODAY} day={day} plan={plan} checks={checks} actions={ACTIONS} />);

describe("FoodToday", () => {
  test("with nothing planned, says what Food is and offers one way in", () => {
    const html = today(EMPTY);
    expect(textOf(html)).toContain("Your meal plan is empty");
    expect(textOf(html)).toContain("Plan your meals");
    expect(html).toContain("bg-accent");
  });

  test("lists the day's planned meals with Done and Skipped, and the targets to tick", () => {
    const html = today(PLAN);
    const text = textOf(html);
    expect(text).toContain("0 of 2 done · Monday");
    expect(text).toContain("Breakfast · 08:00Poha and chaiDoneSkipped");
    expect(text).toContain("DinnerRoti and sabziDoneSkipped");
    expect(text).toContain("0 of 2 ticked");
    expect(text).toContain("8 glasses of water");
    expect(text).not.toContain("No sugar");
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(4);
  });

  test("shows each check in words as well as colour", () => {
    const checks: DayChecks = {
      meals: [
        { meal: "breakfast", status: "done", plan: "Upma" },
        { meal: "dinner", status: "skipped", plan: "Roti and sabzi" },
      ],
      targetIds: ["water"],
    };
    const html = today(PLAN, checks);
    expect(textOf(html)).toContain("1 of 2 done");
    expect(textOf(html)).toContain("Upma");
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(2);
    expect(html).toContain("border-ok-border text-ok");
    expect(spokenTextOf(html)).toContain("1 of 2 ticked");
    expect(html.match(/type="checkbox"[^>]*checked=""/g)).toHaveLength(1);
  });

  test("offers Today and Yesterday, and says when a day has no meals or no targets", () => {
    const html = today({ ...PLAN, targets: [] }, NONE, "2027-01-03");
    const text = textOf(html);
    expect(text).toContain("TodayYesterday");
    expect(html).toMatch(/aria-current="date"[^>]*href="\/food\?day=2027-01-03"|href="\/food\?day=2027-01-03"[^>]*aria-current="date"/);
    expect(text).toContain("Nothing planned for Sunday’s meals. Plan Sunday.");
    expect(text).toContain("No daily targets yet: set your own, like 8 glasses of water. Add a target.");
  });
});

describe("the Plan cards", () => {
  test("show each day's four meals, a dash for one not planned", () => {
    const text = textOf(renderHtml(<PlanWeekCard meals={PLAN.meals} savePlanDay={reply} />));
    expect(text).toContain("MondayBreakfastPoha and chaiLunch—Snacks—DinnerRoti and sabziEdit");
    expect(text).toContain("TuesdayBreakfast—");
  });

  test("list the targets with their actions, the archived apart", () => {
    const html = renderHtml(<TargetsCard targets={PLAN.targets} actions={{ saveTarget: reply, moveTarget: reply, setTargetArchived: reply, deleteTarget: reply }} />);
    const text = textOf(html);
    expect(text).toContain("8 glasses of waterRewordDownArchiveDelete");
    expect(text).toContain("100 g proteinRewordUpArchiveDelete");
    expect(text).toContain("Archived (1)");
    expect(html).toContain('id="targets"');
  });

  test("give each meal a usual time field", () => {
    const html = renderHtml(<MealTimesCard times={PLAN.times} setMealTime={reply} />);
    expect(html.match(/type="time"/g)).toHaveLength(4);
    expect(html).toContain('value="08:00"');
  });

  test("tabs: Today and Plan", () => {
    expect(textOf(renderHtml(<FoodTabs />))).toBe("TodayPlan");
  });
});
