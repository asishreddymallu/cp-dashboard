import type { Metadata } from "next";
import { Suspense } from "react";
import { FoodToday } from "@/components/food/food-today";
import { Card } from "@/components/ui/card";
import { LoadError } from "@/components/ui/load-error";
import { RefreshOnNewDay } from "@/components/ui/refresh-on-new-day";
import { istDay } from "@/lib/date";
import { loadDayChecks, loadFoodPlan } from "@/lib/food/load";
import { checkDay } from "@/lib/food/today";
import { createClient } from "@/lib/supabase/server";
import { checkMeal, tickTarget } from "../food-actions";

export const metadata: Metadata = { title: "Food" };

/** Today's meals and targets to check off (or yesterday's, with ?day=). */
export default function FoodPage({ searchParams }: PageProps<"/food">) {
  return (
    <Suspense fallback={<FoodSkeleton />}>
      <Food searchParams={searchParams} />
    </Suspense>
  );
}

/** The plan and the day's checks, read with the session (RLS), and the clock: read once the request has started. */
async function readFood(searchParams: PageProps<"/food">["searchParams"]) {
  const [{ day: asked }, supabase] = await Promise.all([searchParams, createClient()]);
  const today = istDay(Date.now());
  const day = checkDay(Array.isArray(asked) ? asked[0] : asked, today);
  const [plan, checks] = await Promise.all([loadFoodPlan(supabase), loadDayChecks(supabase, day)]);
  if (!plan.ok || !checks.ok) return { ok: false as const, error: !plan.ok ? plan.error : !checks.ok ? checks.error : "" };
  return { ok: true as const, today, day, plan: plan.data, checks: checks.data };
}

async function Food({ searchParams }: { searchParams: PageProps<"/food">["searchParams"] }) {
  const read = await readFood(searchParams);
  if (!read.ok) {
    return (
      <Card title="Meals">
        <LoadError error={`Couldn't read your meals: ${read.error}`} />
      </Card>
    );
  }
  return (
    <>
      <RefreshOnNewDay day={read.today} />
      <FoodToday today={read.today} day={read.day} plan={read.plan} checks={read.checks} actions={{ checkMeal, tickTarget }} />
    </>
  );
}

function FoodSkeleton() {
  return (
    <Card title="Meals">
      <ul aria-hidden className="divide-y divide-border-subtle">
        {[0, 1, 2].map((row) => (
          <li key={row} className="flex items-center gap-4 px-5 py-3.5">
            <span className="h-4 w-48 rounded-kbd bg-surface-active motion-safe:animate-pulse" />
          </li>
        ))}
      </ul>
    </Card>
  );
}
