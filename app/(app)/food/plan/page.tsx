import type { Metadata } from "next";
import { Suspense } from "react";
import { MealTimesCard, PlanWeekCard, TargetsCard } from "@/components/food/plan-cards";
import { Card } from "@/components/ui/card";
import { LoadError } from "@/components/ui/load-error";
import { loadFoodPlan } from "@/lib/food/load";
import { createClient } from "@/lib/supabase/server";
import { deleteTarget, moveTarget, savePlanDay, saveTarget, setMealTime, setTargetArchived } from "../../food-actions";

export const metadata: Metadata = { title: "Meal plan" };

/** The week's meals, the usual meal times and your daily targets. */
export default function FoodPlanPage() {
  return (
    <Suspense fallback={<PlanSkeleton />}>
      <Plan />
    </Suspense>
  );
}

/** The plan, read with the session (RLS). */
async function Plan() {
  const plan = await loadFoodPlan(await createClient());
  if (!plan.ok) {
    return (
      <Card title="Week">
        <LoadError error={`Couldn't read your meal plan: ${plan.error}`} />
      </Card>
    );
  }
  return (
    <>
      <PlanWeekCard meals={plan.data.meals} savePlanDay={savePlanDay} />
      <TargetsCard targets={plan.data.targets} actions={{ saveTarget, moveTarget, setTargetArchived, deleteTarget }} />
      <MealTimesCard times={plan.data.times} setMealTime={setMealTime} />
    </>
  );
}

function PlanSkeleton() {
  return (
    <Card title="Week">
      <ul aria-hidden className="divide-y divide-border-subtle">
        {[0, 1, 2, 3].map((row) => (
          <li key={row} className="flex items-center gap-4 px-5 py-3.5">
            <span className="h-4 w-24 rounded-kbd bg-surface-active motion-safe:animate-pulse" />
            <span className="h-4 w-56 rounded-kbd bg-surface-active motion-safe:animate-pulse" />
          </li>
        ))}
      </ul>
    </Card>
  );
}
