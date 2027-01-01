import Link from "next/link";
import { Card } from "@/components/ui/card";
import type { DayChecks, FoodPlan } from "@/lib/food/model";
import { dayProgress, mealsFor, targetsFor } from "@/lib/food/today";
import { MealList, TargetList, type FoodCheckActions } from "./checklist";

const LINK = "font-medium text-text underline underline-offset-2";

/**
 * Today's meals on the Today page (docs/FITNESS-FOOD.md): the same checklist
 * as /food, so a meal or a target can be checked off from here.
 */
export function TodayMealsCard({ day, plan, checks, actions }: { day: string; plan: FoodPlan; checks: DayChecks; actions: FoodCheckActions }) {
  const meals = mealsFor(day, plan, checks);
  const targets = targetsFor(plan, checks);
  const progress = dayProgress(meals, targets);

  if (meals.length === 0 && targets.length === 0) {
    return (
      <Card title="Meals">
        <p className="px-5 py-4 text-text-muted">
          {plan.meals.length === 0 ? "No meal plan yet. " : "Nothing planned for today. "}
          <Link href="/food/plan" className={LINK}>
            {plan.meals.length === 0 ? "Plan your meals" : "Meal plan"}
          </Link>
          .
        </p>
      </Card>
    );
  }
  return (
    <Card title="Meals" meta={progress ?? undefined}>
      {meals.length > 0 ? <MealList day={day} meals={meals} checkMeal={actions.checkMeal} /> : null}
      {targets.length > 0 ? (
        <div className={meals.length > 0 ? "border-t border-border-subtle" : ""}>
          <TargetList day={day} targets={targets} tickTarget={actions.tickTarget} />
        </div>
      ) : null}
      <div className="border-t border-border-subtle px-5 py-3 text-right">
        <Link href="/food" className="text-xs font-medium text-text-soft underline underline-offset-2 hover:text-text">
          Food
        </Link>
      </div>
    </Card>
  );
}
