import type { Metadata } from "next";
import { Suspense } from "react";
import { EmptyProgress, LiftDetail, LiftsCard, RecentWorkouts } from "@/components/fitness/progress-cards";
import { Card } from "@/components/ui/card";
import { LoadError } from "@/components/ui/load-error";
import { loadLiftSets, loadRecentSessions, loadSplit } from "@/lib/fitness/load";
import { liftSeries, liftSummaries } from "@/lib/fitness/progress";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Progress" };

const RECENT_WORKOUTS = 10;

/** Progress per lift (best set, estimated 1RM, volume), one lift open from ?lift=, and the last workouts. */
export default function ProgressPage({ searchParams }: PageProps<"/fitness/progress">) {
  return (
    <Suspense fallback={<ProgressSkeleton />}>
      <Progress searchParams={searchParams} />
    </Suspense>
  );
}

/** Every set with its day, the split's names and the last workouts, read with the session (RLS). */
async function Progress({ searchParams }: { searchParams: PageProps<"/fitness/progress">["searchParams"] }) {
  const [{ lift: asked }, supabase] = await Promise.all([searchParams, createClient()]);
  const [split, sets, recent] = await Promise.all([loadSplit(supabase), loadLiftSets(supabase), loadRecentSessions(supabase, RECENT_WORKOUTS)]);
  if (!split.ok || !sets.ok || !recent.ok) {
    const error = !split.ok ? split.error : !sets.ok ? sets.error : !recent.ok ? recent.error : "";
    return (
      <Card title="Lifts">
        <LoadError error={`Couldn't read your progress: ${error}`} />
      </Card>
    );
  }
  const lifts = liftSummaries(sets.data, split.data.exercises);
  if (lifts.length === 0) return <EmptyProgress />;
  const wanted = Array.isArray(asked) ? asked[0] : asked;
  const chosen = lifts.find((lift) => lift.exercise.id === wanted) ?? null;
  const chosenSets = chosen ? sets.data.filter((set) => set.exerciseId === chosen.exercise.id) : [];
  return (
    <>
      {chosen ? <LiftDetail lift={chosen} points={liftSeries(chosenSets)} sets={chosenSets} /> : null}
      <LiftsCard lifts={lifts} chosen={chosen?.exercise.id ?? null} />
      <RecentWorkouts sessions={recent.data} workouts={split.data.workouts} />
    </>
  );
}

function ProgressSkeleton() {
  return (
    <Card title="Lifts">
      <ul aria-hidden className="divide-y divide-border-subtle">
        {[0, 1, 2].map((row) => (
          <li key={row} className="flex items-center gap-4 px-5 py-3.5">
            <span className="h-4 w-40 rounded-kbd bg-surface-active motion-safe:animate-pulse" />
          </li>
        ))}
      </ul>
    </Card>
  );
}
