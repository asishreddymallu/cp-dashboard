import Link from "next/link";
import { Card } from "@/components/ui/card";
import { SECONDARY_BUTTON } from "@/components/ui/controls";
import { CheckIcon } from "@/components/ui/icons";
import { ISO_WEEKDAY_NAMES, istWeekday, WEEKDAYS } from "@/lib/date";
import { formatDuration, formatTarget, formatThousands } from "@/lib/fitness/format";
import { summarize, type DayView, type WorkoutCard } from "@/lib/fitness/today";

/** Rows before "N more" (Miller's law: about seven). */
const SHOWN = 7;
const LINK = "font-medium text-text underline underline-offset-2";

/**
 * Today's workout on the Today page (docs/FITNESS-FOOD.md): the planned
 * workout's exercises with the sets logged so far, or how it went, or a
 * rest day; logging happens on /fitness.
 */
export function TodayWorkoutCard({ day, view }: { day: string; view: DayView }) {
  const weekday = WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()] ?? "";

  if (view.kind === "no-workouts") {
    return (
      <Card title="Today's workout">
        <p className="px-5 py-4 text-text-muted">
          No split yet.{" "}
          <Link href="/fitness/split" className={LINK}>
            Set up your week
          </Link>
          .
        </p>
      </Card>
    );
  }
  if (view.kind === "rest") {
    return (
      <Card title="Today's workout" meta={`${weekday} · Rest day`}>
        <p className="px-5 py-4 text-text-soft">
          Rest day.
          {view.next ? ` Next: ${view.next.workout.name} on ${ISO_WEEKDAY_NAMES[istWeekday(view.next.day) - 1]}.` : " Nothing on the week yet."}
        </p>
      </Card>
    );
  }

  const [card, ...more] = view.cards;
  if (!card) return null;
  const { workout, session, exercises } = card;
  const logged = session?.sets.length ?? 0;
  const shown = exercises.slice(0, SHOWN);
  const action = session?.status === "done" || session?.status === "skipped" ? "See workout" : logged > 0 ? "Continue" : "Start workout";
  const footnote = [
    exercises.length > SHOWN ? `${exercises.length - SHOWN} more exercises` : null,
    more.length > 0 ? `${more.length} more ${more.length === 1 ? "workout" : "workouts"} today` : null,
  ]
    .filter((part) => part !== null)
    .join(" · ");

  return (
    <Card title="Today's workout" meta={`${weekday} · ${workout.name}`}>
      {session?.status === "done" ? (
        <DoneLine card={card} />
      ) : session?.status === "skipped" ? (
        <p className="px-5 py-4 text-text-muted">Skipped today.</p>
      ) : exercises.length === 0 ? (
        <p className="px-5 py-4 text-text-muted">{workout.name} has no exercises yet.</p>
      ) : (
        <ul className="divide-y divide-border-subtle">
          {shown.map((exercise) => {
            const target = exercise.target?.targetSets ?? 0;
            const complete = target > 0 && exercise.sets.length >= target;
            return (
              <li key={exercise.exerciseId} className="flex items-baseline gap-3 px-5 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{exercise.name}</span>
                  {exercise.target ? <span className="block text-xs text-text-muted">{formatTarget(exercise.target)}</span> : null}
                </span>
                <span className={`flex items-center gap-1 font-mono text-xs ${complete ? "text-ok" : "text-text-muted"}`}>
                  {complete ? <CheckIcon className="shrink-0" /> : null}
                  <span className="sr-only">Sets logged: </span>
                  {exercise.sets.length}/{target}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle px-5 py-3">
        <span className="text-xs text-text-muted">{footnote}</span>
        <Link href="/fitness" className={SECONDARY_BUTTON}>
          {action}
        </Link>
      </div>
    </Card>
  );
}

/** "Done · 52 min · 24 sets · 8,420 kg", with a check. */
function DoneLine({ card }: { card: WorkoutCard }) {
  if (!card.session) return null;
  const summary = summarize(card.session, card.exercises, []);
  return (
    <p className="flex flex-wrap items-center gap-x-2 px-5 py-4 font-medium">
      <CheckIcon className="shrink-0 text-ok" />
      Done
      {summary.durationMs !== null ? ` · ${formatDuration(summary.durationMs)}` : ""} · {summary.sets} {summary.sets === 1 ? "set" : "sets"}
      {summary.volumeKg > 0 ? ` · ${formatThousands(summary.volumeKg)} kg` : ""}
    </p>
  );
}
