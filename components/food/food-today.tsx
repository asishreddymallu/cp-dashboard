import Link from "next/link";
import { Card } from "@/components/ui/card";
import { PRIMARY_BUTTON } from "@/components/ui/controls";
import { ISO_WEEKDAY_NAMES, istWeekday, shiftDay } from "@/lib/date";
import type { DayChecks, FoodPlan } from "@/lib/food/model";
import { mealsFor, targetsFor } from "@/lib/food/today";
import { MealList, TargetList, type FoodCheckActions } from "./checklist";

interface FoodTodayProps {
  today: string;
  day: string;
  plan: FoodPlan;
  checks: DayChecks;
  actions: FoodCheckActions;
}

const LINK = "font-medium text-text underline underline-offset-2";

/** /food: today's (or yesterday's) meals to check off, then the targets to tick; or the empty state. */
export function FoodToday({ today, day, plan, checks, actions }: FoodTodayProps) {
  const meals = mealsFor(day, plan, checks);
  const targets = targetsFor(plan, checks);
  const nothingSetUp = plan.meals.length === 0 && plan.targets.every((target) => target.archivedAt !== null);
  if (nothingSetUp && meals.length === 0) return <EmptyFood />;
  const weekday = ISO_WEEKDAY_NAMES[istWeekday(day) - 1] ?? "";
  const mealsDone = meals.filter((meal) => meal.status === "done").length;
  const ticked = targets.filter((row) => row.done).length;

  return (
    <>
      <DaySwitch today={today} day={day} />
      <Card title="Meals" meta={meals.length > 0 ? `${mealsDone} of ${meals.length} done · ${weekday}` : weekday}>
        {meals.length > 0 ? (
          <MealList day={day} meals={meals} checkMeal={actions.checkMeal} />
        ) : (
          <p className="px-5 py-4 text-text-muted">
            Nothing planned for {weekday}&rsquo;s meals.{" "}
            <Link href="/food/plan" className={LINK}>
              Plan {weekday}
            </Link>
            .
          </p>
        )}
      </Card>
      <Card title="Targets" meta={targets.length > 0 ? `${ticked} of ${targets.length} ticked` : undefined}>
        {targets.length > 0 ? (
          <TargetList day={day} targets={targets} tickTarget={actions.tickTarget} />
        ) : (
          <p className="px-5 py-4 text-text-muted">
            No daily targets yet: set your own, like 8 glasses of water.{" "}
            <Link href="/food/plan#targets" className={LINK}>
              Add a target
            </Link>
            .
          </p>
        )}
      </Card>
    </>
  );
}

/** Today and Yesterday: yesterday stays open, for a dinner ticked the next morning. */
export function DaySwitch({ today, day }: { today: string; day: string }) {
  const yesterday = shiftDay(today, -1);
  const link = (href: string, label: string, current: boolean) => (
    <Link
      href={href}
      aria-current={current ? "date" : undefined}
      className={`inline-flex h-9 items-center rounded-control border px-3 font-medium whitespace-nowrap ${
        current ? "border-accent-border bg-accent-bg text-text" : "border-border-strong text-text-muted hover:bg-surface-hover hover:text-text"
      }`}
    >
      {label}
    </Link>
  );
  return (
    <nav aria-label="Day to check" className="flex gap-2">
      {link("/food", "Today", day === today)}
      {link(`/food?day=${yesterday}`, "Yesterday", day === yesterday)}
    </nav>
  );
}

/** Nothing planned and no targets: what Food is, and the one way in. */
export function EmptyFood() {
  return (
    <Card title="Your meal plan is empty">
      <div className="flex flex-col items-start gap-4 px-5 py-5">
        <p className="max-w-prose text-text-soft">
          Plan your week in your own words: what you&rsquo;ll have for breakfast, lunch, snacks and dinner each day, and any daily
          targets you set yourself, like 8 glasses of water. Each day here is then a checklist.
        </p>
        <Link href="/food/plan" className={PRIMARY_BUTTON}>
          Plan your meals
        </Link>
      </div>
    </Card>
  );
}
