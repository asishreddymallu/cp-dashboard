import { istDay, istWeekday, shiftDay } from "@/lib/date";
import { formatKg } from "./format";
import {
  LOG_WINDOW_DAYS,
  active,
  type DatedSet,
  type LoggedSet,
  type Session,
  type Split,
  type Workout,
  type WorkoutExercise,
} from "./model";
import { bestEstimate, newBestIds, volumeKg } from "./progress";

/*
 * The Today view of /fitness (docs/FITNESS-FOOD.md): which workouts a day
 * shows, what you did last time, and how a finished workout went. Days are
 * India-time dates; a workout can be logged for today and the 6 days before.
 */

/** The days a workout can be logged for, today first. */
export function logWindow(today: string): string[] {
  return Array.from({ length: LOG_WINDOW_DAYS }, (_, back) => shiftDay(today, -back));
}

export function inLogWindow(day: string, today: string): boolean {
  return day <= today && day >= shiftDay(today, -(LOG_WINDOW_DAYS - 1));
}

/** The day a ?day= value names when it's in the window; today otherwise. */
export function chosenDay(value: string | undefined, today: string): string {
  return value !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(value) && inLogWindow(value, today) ? value : today;
}

/** An exercise as a workout card shows it: its targets, if it's still in the workout, and the sets logged. */
export interface PlannedExercise {
  exerciseId: string;
  name: string;
  target: WorkoutExercise | null;
  sets: LoggedSet[];
}

export interface WorkoutCard {
  workout: Workout;
  /** Null until something is logged, or it's finished or skipped. */
  session: Session | null;
  /** The week has it on this day. */
  planned: boolean;
  usualTime: string | null;
  exercises: PlannedExercise[];
}

export interface NextWorkout {
  day: string;
  workout: Workout;
}

export type DayView =
  /** No workouts at all yet: the empty state. */
  | { kind: "no-workouts" }
  /** Nothing planned or logged for the day. */
  | { kind: "rest"; next: NextWorkout | null; others: Workout[] }
  /** The planned workout and any logged, the planned one first. */
  | { kind: "workouts"; cards: WorkoutCard[]; others: Workout[] };

/** What /fitness shows for `day`, from the split and that day's sessions. */
export function dayView(day: string, split: Split, sessions: readonly Session[]): DayView {
  const workouts = new Map(split.workouts.map((workout) => [workout.id, workout]));
  const splitDay = split.days.find((each) => each.weekday === istWeekday(day));
  const planned = splitDay ? (workouts.get(splitDay.workoutId) ?? null) : null;
  const onDay = sessions
    .filter((session) => session.day === day && workouts.has(session.workoutId))
    .sort((a, b) => rankOf(a.workoutId, planned, workouts) - rankOf(b.workoutId, planned, workouts) || nameOf(a, workouts).localeCompare(nameOf(b, workouts)));

  const cards: WorkoutCard[] = onDay.map((session) => {
    const workout = workouts.get(session.workoutId) as Workout;
    const isPlanned = workout.id === planned?.id;
    return card(workout, session, isPlanned, isPlanned ? (splitDay?.usualTime ?? null) : null, split);
  });
  if (planned && !onDay.some((session) => session.workoutId === planned.id)) {
    cards.unshift(card(planned, null, true, splitDay?.usualTime ?? null, split));
  }
  const shown = new Set(cards.map((each) => each.workout.id));
  const others = active(split.workouts)
    .filter((workout) => !shown.has(workout.id))
    .sort((a, b) => a.name.localeCompare(b.name));

  if (cards.length > 0) return { kind: "workouts", cards, others };
  if (active(split.workouts).length === 0) return { kind: "no-workouts" };
  return { kind: "rest", next: nextPlanned(day, split), others };
}

const rankOf = (workoutId: string, planned: Workout | null, workouts: Map<string, Workout>) =>
  workoutId === planned?.id ? 0 : workouts.has(workoutId) ? 1 : 2;
const nameOf = (session: Session, workouts: Map<string, Workout>) => workouts.get(session.workoutId)?.name ?? "";

function card(workout: Workout, session: Session | null, planned: boolean, usualTime: string | null, split: Split): WorkoutCard {
  return { workout, session, planned, usualTime, exercises: exercisesFor(workout.id, split, session) };
}

/**
 * A workout's exercises in order, each with its sets; then any exercise with
 * sets logged that the workout no longer has, so nothing logged is hidden.
 */
export function exercisesFor(workoutId: string, split: Split, session: Session | null): PlannedExercise[] {
  const names = new Map(split.exercises.map((exercise) => [exercise.id, exercise.name]));
  const sets = session?.sets ?? [];
  const setsOf = (exerciseId: string) =>
    sets.filter((set) => set.exerciseId === exerciseId).sort((a, b) => a.setNumber - b.setNumber);
  const targets = split.workoutExercises
    .filter((target) => target.workoutId === workoutId)
    .sort((a, b) => a.position - b.position);
  const inWorkout = new Set(targets.map((target) => target.exerciseId));
  const dropped = [...new Set(sets.map((set) => set.exerciseId))].filter((id) => !inWorkout.has(id));
  return [
    ...targets.map((target) => ({ exerciseId: target.exerciseId, name: names.get(target.exerciseId) ?? "Exercise", target, sets: setsOf(target.exerciseId) })),
    ...dropped.map((exerciseId) => ({ exerciseId, name: names.get(exerciseId) ?? "Exercise", target: null, sets: setsOf(exerciseId) })),
  ];
}

/** The next day after `day`, within a week, that the week has an active workout on. */
export function nextPlanned(day: string, split: Split): NextWorkout | null {
  const workouts = new Map(active(split.workouts).map((workout) => [workout.id, workout]));
  for (let ahead = 1; ahead <= 7; ahead += 1) {
    const next = shiftDay(day, ahead);
    const splitDay = split.days.find((each) => each.weekday === istWeekday(next));
    const workout = splitDay ? workouts.get(splitDay.workoutId) : undefined;
    if (workout) return { day: next, workout };
  }
  return null;
}

/** The exercise's sets on the last day before `day` it was done, in set order. */
export function lastTime(exerciseId: string, day: string, history: readonly DatedSet[]): { day: string; sets: DatedSet[] } | null {
  const before = history.filter((set) => set.exerciseId === exerciseId && set.day < day);
  const last = before.reduce<string | null>((latest, set) => (latest === null || set.day > latest ? set.day : latest), null);
  if (last === null) return null;
  return { day: last, sets: before.filter((set) => set.day === last).sort((a, b) => a.setNumber - b.setNumber) };
}

/** What a set's inputs start with: last time's same set (or its last one), else the target. */
export function prefill(index: number, target: WorkoutExercise | null, last: { sets: readonly DatedSet[] } | null): { reps: string; kg: string } {
  const lastSet = last?.sets[index] ?? last?.sets.at(-1);
  const reps = lastSet?.reps ?? target?.repsLow;
  const kg = lastSet ? lastSet.weightKg : (target?.targetWeightKg ?? null);
  return { reps: reps === undefined ? "" : String(reps), kg: kg === null ? "" : formatKg(kg) };
}

/**
 * The best estimate among an exercise's sets before `day`, and those logged
 * in the session so far: what a new set has to beat to be a new best.
 */
export function bestBefore(exerciseId: string, day: string, history: readonly DatedSet[], session: readonly LoggedSet[]): number | null {
  return bestEstimate([
    ...history.filter((set) => set.exerciseId === exerciseId && set.day < day),
    ...session.filter((set) => set.exerciseId === exerciseId),
  ]);
}

/** Where the next set to log is: the first exercise, in an open card, short of its target sets. */
export function nextSet(cards: readonly WorkoutCard[]): { workoutId: string; exerciseId: string } | null {
  for (const each of cards) {
    if (each.session?.status === "done" || each.session?.status === "skipped") continue;
    const exercise = each.exercises.find((planned) => planned.target !== null && planned.sets.length < planned.target.targetSets);
    if (exercise) return { workoutId: each.workout.id, exerciseId: exercise.exerciseId };
  }
  return null;
}

export interface SessionSummary {
  sets: number;
  volumeKg: number;
  /** From the first set to Finish, when the sets were logged on the workout's own day; null otherwise. */
  durationMs: number | null;
  /** Each lift's best new best in the session, in the workout's order. */
  newBests: LoggedSet[];
}

/** How a workout went. `history` is every set of its lifts, this session's included. */
export function summarize(session: Session, exercises: readonly PlannedExercise[], history: readonly DatedSet[]): SessionSummary {
  const firstLogged = session.sets.reduce<number | null>((first, set) => (first === null || set.loggedAt < first ? set.loggedAt : first), null);
  const onItsDay = firstLogged !== null && istDay(firstLogged) === session.day;
  const bests = newBestIds(history);
  const newBests = exercises.flatMap((exercise) => {
    const flagged = session.sets.filter((set) => set.exerciseId === exercise.exerciseId && bests.has(set.id));
    return flagged.length > 0 ? [flagged.at(-1) as LoggedSet] : [];
  });
  return {
    sets: session.sets.length,
    volumeKg: volumeKg(session.sets),
    durationMs: onItsDay && session.finishedAt !== null && firstLogged !== null ? session.finishedAt - firstLogged : null,
    newBests,
  };
}
