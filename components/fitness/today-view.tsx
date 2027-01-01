import Link from "next/link";
import { Card } from "@/components/ui/card";
import { PRIMARY_BUTTON } from "@/components/ui/controls";
import type { ChangeAction } from "@/components/ui/use-change";
import { ISO_WEEKDAY_NAMES, istWeekday } from "@/lib/date";
import type { DatedSet } from "@/lib/fitness/model";
import { newBestIds } from "@/lib/fitness/progress";
import { nextSet, type DayView } from "@/lib/fitness/today";
import { DayPicker, dayName } from "./day-picker";
import { OtherWorkout } from "./other-workout";
import { RestTimerProvider } from "./rest-timer";
import { WorkoutCard, type WorkoutCardActions } from "./workout-card";

export interface FitnessTodayActions extends WorkoutCardActions {
  startWorkout: ChangeAction;
}

interface TodayViewProps {
  today: string;
  day: string;
  now: number;
  view: DayView;
  /** Every set of the lifts on the page, all days: last time, and new bests. */
  history: readonly DatedSet[];
  actions: FitnessTodayActions;
}

/** /fitness: the day picker, then the day's workouts, a rest day, or the empty state. */
export function TodayView({ today, day, now, view, history, actions }: TodayViewProps) {
  return (
    <>
      <DayPicker today={today} chosen={day} />
      <DayBody today={today} day={day} now={now} view={view} history={history} actions={actions} />
    </>
  );
}

function DayBody({ today, day, now, view, history, actions }: TodayViewProps) {
  if (view.kind === "no-workouts") return <EmptyWeek />;
  const weekday = ISO_WEEKDAY_NAMES[istWeekday(day) - 1] ?? "";

  if (view.kind === "rest") {
    return (
      <Card title="Rest day" meta={dayName(day, today)}>
        <div className="flex flex-col gap-4 px-5 py-4">
          <p className="text-text-soft">
            Nothing on the week for {weekday}.
            {view.next ? ` Next: ${view.next.workout.name} on ${ISO_WEEKDAY_NAMES[istWeekday(view.next.day) - 1]}.` : ""}
          </p>
          {view.next === null ? (
            <p className="text-text-muted">
              No workout is on the week yet:{" "}
              <Link href="/fitness/split" className="font-medium text-text underline underline-offset-2">
                put one on a day
              </Link>
              .
            </p>
          ) : null}
          <OtherWorkout day={day} workouts={view.others} label="Train anyway" start={actions.startWorkout} />
        </div>
      </Card>
    );
  }

  const next = nextSet(view.cards);
  const bests = newBestIds(history);
  const open = view.cards.some((card) => card.session?.status !== "done" && card.session?.status !== "skipped");
  return (
    <RestTimerProvider enabled={day === today} keepAwake={day === today && open}>
      {view.cards.map((card) => (
        <WorkoutCard
          key={card.workout.id}
          day={day}
          card={card}
          history={history}
          newBests={bests}
          nextExerciseId={next?.workoutId === card.workout.id ? next.exerciseId : null}
          now={now}
          actions={actions}
        />
      ))}
      <OtherWorkout day={day} workouts={view.others} label="Do another workout" start={actions.startWorkout} />
    </RestTimerProvider>
  );
}

/** No workouts at all yet: what the split is, and the one way in. */
export function EmptyWeek() {
  return (
    <Card title="Your week is empty">
      <div className="flex flex-col items-start gap-4 px-5 py-5">
        <p className="max-w-prose text-text-soft">
          Name a workout like Push, give it exercises with sets × reps, then put it on the days you train. Each day here then shows
          that day&rsquo;s workout, ready to log.
        </p>
        <Link href="/fitness/split" className={PRIMARY_BUTTON}>
          Set up your split
        </Link>
      </div>
    </Card>
  );
}
