import type { Metadata } from "next";
import { Suspense } from "react";
import { ExercisesCard } from "@/components/fitness/exercises-card";
import { WeekCard } from "@/components/fitness/week-card";
import { WorkoutsCard } from "@/components/fitness/workouts-card";
import { Card } from "@/components/ui/card";
import { LoadError } from "@/components/ui/load-error";
import { loadSplit } from "@/lib/fitness/load";
import { active } from "@/lib/fitness/model";
import { createClient } from "@/lib/supabase/server";
import {
  deleteExercise,
  deleteWorkout,
  moveWorkoutExercise,
  removeWorkoutExercise,
  saveExercise,
  saveWorkout,
  saveWorkoutExercise,
  setExerciseArchived,
  setSplitDay,
  setWorkoutArchived,
} from "../../fitness-actions";

export const metadata: Metadata = { title: "Split" };

/** The weekly split: the week, the workouts and their targets, and your exercises. */
export default function SplitPage() {
  return (
    <Suspense fallback={<SplitSkeleton />}>
      <Split />
    </Suspense>
  );
}

/** The split, read with the session (RLS). */
async function Split() {
  const split = await loadSplit(await createClient());
  if (!split.ok) {
    return (
      <Card title="Workouts">
        <LoadError error={`Couldn't read your split: ${split.error}`} />
      </Card>
    );
  }
  const workouts = active(split.data.workouts);
  return (
    <>
      {/* The week needs a workout to put on it: until there's one, the Workouts card leads. */}
      {workouts.length > 0 ? <WeekCard days={split.data.days} workouts={workouts} setSplitDay={setSplitDay} /> : null}
      <WorkoutsCard
        split={split.data}
        actions={{ saveWorkout, setWorkoutArchived, deleteWorkout, saveWorkoutExercise, moveWorkoutExercise, removeWorkoutExercise }}
      />
      <ExercisesCard exercises={split.data.exercises} actions={{ saveExercise, setExerciseArchived, deleteExercise }} />
    </>
  );
}

function SplitSkeleton() {
  return (
    <Card title="Week">
      <ul aria-hidden className="divide-y divide-border-subtle">
        {[0, 1, 2, 3].map((row) => (
          <li key={row} className="flex items-center gap-4 px-5 py-3.5">
            <span className="h-4 w-24 rounded-kbd bg-surface-active motion-safe:animate-pulse" />
            <span className="h-9 w-36 rounded-control bg-surface-active motion-safe:animate-pulse" />
          </li>
        ))}
      </ul>
    </Card>
  );
}
