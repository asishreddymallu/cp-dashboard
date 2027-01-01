import Link from "next/link";
import { Card } from "@/components/ui/card";
import { CheckIcon } from "@/components/ui/icons";
import { formatDuration, formatE1rm, formatSet, formatThousands } from "@/lib/fitness/format";
import type { DatedSet } from "@/lib/fitness/model";
import { estimatedOneRepMax } from "@/lib/fitness/progress";
import { bestBefore, lastTime, summarize, type WorkoutCard as Card_ } from "@/lib/fitness/today";
import { CountUp } from "./count-up";
import { ExerciseLog, type ExerciseLogActions } from "./exercise-log";
import { SessionActions, type SessionActionsProps } from "./session-actions";

/** A summary counts up when the workout was finished this recently: it's the finish, not a later visit. */
const FRESH_MS = 15_000;

export interface WorkoutCardActions extends ExerciseLogActions {
  session: SessionActionsProps["actions"];
}

interface WorkoutCardProps {
  day: string;
  card: Card_;
  history: readonly DatedSet[];
  newBests: ReadonlySet<string>;
  /** The exercise holding the page's next set, if it's in this card. */
  nextExerciseId: string | null;
  now: number;
  actions: WorkoutCardActions;
}

/** One workout on a day: its exercises with their sets, then how it went and its buttons. */
export function WorkoutCard({ day, card, history, newBests, nextExerciseId, now, actions }: WorkoutCardProps) {
  const { workout, session, planned, usualTime, exercises } = card;
  const status = session?.status ?? null;
  const meta =
    status === "done" ? "Done" : status === "skipped" ? "Skipped" : planned ? (usualTime ? `Planned · usually ${usualTime}` : "Planned") : "Extra workout";

  return (
    <Card title={workout.name} meta={meta}>
      {exercises.length === 0 ? (
        <p className="px-5 py-4 text-text-muted">
          {workout.name} has no exercises yet.{" "}
          <Link href="/fitness/split" className="font-medium text-text underline underline-offset-2">
            Add them on the Split
          </Link>
          .
        </p>
      ) : (
        <div className="divide-y divide-border-subtle">
          {exercises.map((exercise, index) => (
            <ExerciseLog
              key={exercise.exerciseId}
              day={day}
              workoutId={workout.id}
              workoutName={workout.name}
              exercise={exercise}
              lastTime={lastTime(exercise.exerciseId, day, history)}
              bestBefore={bestBefore(exercise.exerciseId, day, history, session?.sets ?? [])}
              newBestIds={exercise.sets.filter((set) => newBests.has(set.id)).map((set) => set.id)}
              nextExerciseName={exercises[index + 1]?.name ?? null}
              isNext={nextExerciseId === exercise.exerciseId}
              editable={status !== "skipped"}
              actions={actions}
            />
          ))}
        </div>
      )}
      {session?.status === "done" ? (
        <SessionSummaryView summary={summarize(session, exercises, history)} exercises={exercises} fresh={session.finishedAt !== null && now - session.finishedAt < FRESH_MS} />
      ) : null}
      <SessionActions
        day={day}
        workoutId={workout.id}
        workoutName={workout.name}
        session={session ? { id: session.id, status: session.status, sets: session.sets.length } : null}
        planned={planned}
        actions={actions.session}
      />
    </Card>
  );
}

interface SessionSummaryViewProps {
  summary: ReturnType<typeof summarize>;
  exercises: Card_["exercises"];
  /** Just finished: the check draws and the numbers count up. */
  fresh: boolean;
}

/** "Done · 52 min · 24 sets · 8,420 kg", then each new best: the workout's peak moment. */
export function SessionSummaryView({ summary, exercises, fresh }: SessionSummaryViewProps) {
  const names = new Map(exercises.map((exercise) => [exercise.exerciseId, exercise.name]));
  return (
    <div className="flex flex-col gap-1 border-t border-border-subtle px-5 py-4">
      <p className="flex flex-wrap items-center gap-x-2 font-semibold">
        <CheckIcon className="shrink-0 text-ok" reveal={fresh} />
        <span>Done</span>
        {summary.durationMs !== null ? <span>· {formatDuration(summary.durationMs)}</span> : null}
        <span>
          · <CountUp value={summary.sets} format={(value) => String(Math.round(value))} animate={fresh} /> {summary.sets === 1 ? "set" : "sets"}
        </span>
        {summary.volumeKg > 0 ? (
          <span>
            · <CountUp value={summary.volumeKg} format={formatThousands} animate={fresh} /> kg
          </span>
        ) : null}
      </p>
      {summary.newBests.map((set) => {
        const e1rm = estimatedOneRepMax(set.weightKg, set.reps);
        return (
          <p key={set.id} className="text-text-soft">
            New best: {names.get(set.exerciseId) ?? "Exercise"} {formatSet(set)}
            {e1rm === null ? "" : ` (estimated 1RM ${formatE1rm(e1rm)} kg)`}
          </p>
        );
      })}
    </div>
  );
}
