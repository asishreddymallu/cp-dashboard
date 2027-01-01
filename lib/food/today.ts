import { istWeekday, shiftDay } from "@/lib/date";
import { MEALS, MEAL_NAMES, type DayChecks, type FoodPlan, type Meal, type MealStatus, type Target } from "./model";

/*
 * A day's food checklist (docs/FITNESS-FOOD.md): its planned meals, each
 * done or skipped, and your targets, ticked or not. Days are India-time
 * dates; checks can be made for today or yesterday.
 */

/** Today or yesterday: the days a check can be made for (a dinner ticked the next morning). */
export function inCheckWindow(day: string, today: string): boolean {
  return day === today || day === shiftDay(today, -1);
}

/** The day a ?day= value names when it's yesterday; today otherwise. */
export function checkDay(value: string | undefined, today: string): string {
  return value !== undefined && value === shiftDay(today, -1) ? value : today;
}

export interface MealRow {
  meal: Meal;
  name: string;
  /** The day's plan: the week's for its weekday, or, once checked, what it said then. */
  plan: string | null;
  usualTime: string | null;
  status: MealStatus | null;
}

/**
 * The day's meals in order: the ones the week plans for its weekday, and any
 * checked that the plan no longer has, so a checked meal never vanishes.
 */
export function mealsFor(day: string, plan: FoodPlan, checks: DayChecks): MealRow[] {
  const weekday = istWeekday(day);
  return MEALS.flatMap((meal) => {
    const planned = plan.meals.find((each) => each.weekday === weekday && each.meal === meal)?.plan ?? null;
    const check = checks.meals.find((each) => each.meal === meal) ?? null;
    if (planned === null && check === null) return [];
    return [
      {
        meal,
        name: MEAL_NAMES[meal],
        plan: check?.plan ?? planned,
        usualTime: plan.times.find((each) => each.meal === meal)?.usualTime ?? null,
        status: check?.status ?? null,
      },
    ];
  });
}

export interface TargetRow {
  target: Target;
  done: boolean;
}

/** Your active targets in order, each ticked or not for the day. */
export function targetsFor(plan: FoodPlan, checks: DayChecks): TargetRow[] {
  const ticked = new Set(checks.targetIds);
  return plan.targets
    .filter((target) => target.archivedAt === null)
    .sort((a, b) => a.position - b.position)
    .map((target) => ({ target, done: ticked.has(target.id) }));
}

/** "2 of 4 meals · 1 of 3 targets": how the day is going, or null when there's nothing to check. */
export function dayProgress(meals: readonly MealRow[], targets: readonly TargetRow[]): string | null {
  const parts = [
    meals.length === 0 ? null : `${meals.filter((meal) => meal.status === "done").length} of ${meals.length} ${meals.length === 1 ? "meal" : "meals"}`,
    targets.length === 0 ? null : `${targets.filter((row) => row.done).length} of ${targets.length} ${targets.length === 1 ? "target" : "targets"}`,
  ].filter((part) => part !== null);
  return parts.length === 0 ? null : parts.join(" · ");
}
