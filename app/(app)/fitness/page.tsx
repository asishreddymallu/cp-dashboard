import type { Metadata } from "next";
import { Suspense } from "react";
import { TodayView, type FitnessTodayActions } from "@/components/fitness/today-view";
import { Card } from "@/components/ui/card";
import { LoadError } from "@/components/ui/load-error";
import { RefreshOnNewDay } from "@/components/ui/refresh-on-new-day";
import { istDay } from "@/lib/date";
import { loadLiftSets, loadSessions, loadSplit } from "@/lib/fitness/load";
import { chosenDay, dayView } from "@/lib/fitness/today";
import { createClient } from "@/lib/supabase/server";
import {
  deleteSet,
  discardSession,
  finishSession,
  logSet,
  reopenSession,
  skipDay,
  startWorkout,
} from "../fitness-actions";

export const metadata: Metadata = { title: "Fitness" };

const ACTIONS: FitnessTodayActions = {
  logSet,
  deleteSet,
  startWorkout,
  session: { finish: finishSession, reopen: reopenSession, skip: skipDay, discard: discardSession },
};

/** The day's workout to log (today, or ?day= one of the 6 before it), with the rest timer. */
export default function FitnessPage({ searchParams }: PageProps<"/fitness">) {
  return (
    <Suspense fallback={<TodaySkeleton />}>
      <Today searchParams={searchParams} />
    </Suspense>
  );
}

/**
 * The split, the day's sessions and the history of their lifts, read with
 * the session (RLS), and the clock: read once the request has started, never while prerendering.
 */
async function readDay(searchParams: PageProps<"/fitness">["searchParams"]) {
  const [{ day: asked }, supabase] = await Promise.all([searchParams, createClient()]);
  const now = Date.now();
  const today = istDay(now);
  const day = chosenDay(Array.isArray(asked) ? asked[0] : asked, today);
  const [split, sessions] = await Promise.all([loadSplit(supabase), loadSessions(supabase, day, day)]);
  if (!split.ok || !sessions.ok) return { ok: false as const, error: !split.ok ? split.error : !sessions.ok ? sessions.error : "" };
  const view = dayView(day, split.data, sessions.data);
  const lifts = view.kind === "workouts" ? [...new Set(view.cards.flatMap((card) => card.exercises.map((exercise) => exercise.exerciseId)))] : [];
  const history = await loadLiftSets(supabase, lifts);
  // Last time and new bests are extras: without them, the day still logs.
  if (!history.ok) console.error("[fitness] couldn't read the lifts' history:", history.error);
  return { ok: true as const, now, today, day, view, history: history.ok ? history.data : [] };
}

async function Today({ searchParams }: { searchParams: PageProps<"/fitness">["searchParams"] }) {
  const read = await readDay(searchParams);
  if (!read.ok) {
    return (
      <Card title="Today's workout">
        <LoadError error={`Couldn't read your workouts: ${read.error}`} />
      </Card>
    );
  }
  return (
    <>
      <RefreshOnNewDay day={read.today} />
      <TodayView today={read.today} day={read.day} now={read.now} view={read.view} history={read.history} actions={ACTIONS} />
    </>
  );
}

function TodaySkeleton() {
  return (
    <Card title="Today's workout">
      <ul aria-hidden className="divide-y divide-border-subtle">
        {[0, 1, 2].map((row) => (
          <li key={row} className="flex items-center gap-4 px-5 py-4">
            <span className="h-4 w-32 rounded-kbd bg-surface-active motion-safe:animate-pulse" />
            <span className="h-9 w-48 rounded-control bg-surface-active motion-safe:animate-pulse" />
          </li>
        ))}
      </ul>
    </Card>
  );
}
