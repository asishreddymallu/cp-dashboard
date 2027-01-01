/**
 * Food as the app uses it (docs/FITNESS-FOOD.md): your meal plan by day of
 * the week, when you usually have each meal, the daily targets you set
 * yourself, and each India-time day's check. No calories, no nutrition:
 * your own plan and checklist.
 */

export const MEALS = ["breakfast", "lunch", "snacks", "dinner"] as const;
export type Meal = (typeof MEALS)[number];

export const MEAL_NAMES: Readonly<Record<Meal, string>> = { breakfast: "Breakfast", lunch: "Lunch", snacks: "Snacks", dinner: "Dinner" };

/** A meal's plan is at most this long, in your own words. */
export const MAX_PLAN_LENGTH = 300;
export const MAX_TARGET_LABEL = 60;
/** More targets than a day's checklist should hold (Miller's law, with room). */
export const MAX_TARGETS = 20;

export const MEAL_STATUSES = ["done", "skipped"] as const;
export type MealStatus = (typeof MEAL_STATUSES)[number];

/** What you plan to eat for a meal on a day of the week. */
export interface PlannedMeal {
  /** ISO: 1 is Monday, 7 Sunday. */
  weekday: number;
  meal: Meal;
  plan: string;
}

/** When you usually have a meal: "08:00", India time. */
export interface MealTime {
  meal: Meal;
  usualTime: string;
}

/** A daily target you set yourself: "8 glasses of water". */
export interface Target {
  id: string;
  label: string;
  position: number;
  archivedAt: number | null;
}

export interface FoodPlan {
  meals: PlannedMeal[];
  times: MealTime[];
  /** Active ones first by position, then the archived. */
  targets: Target[];
}

/** A meal checked on a day, with what the plan said then. */
export interface MealCheck {
  meal: Meal;
  status: MealStatus;
  plan: string | null;
}

/** A day's checks: the meals done or skipped, and the targets ticked. */
export interface DayChecks {
  meals: MealCheck[];
  targetIds: string[];
}
