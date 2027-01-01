/**
 * Fitness as the app uses it (docs/FITNESS-FOOD.md): the exercises you do,
 * the workouts of your weekly split and their targets, the week, and the
 * sessions and sets you log, each on an India-time day.
 */

/** How far back a workout can be logged or edited: today and the 6 days before it. */
export const LOG_WINDOW_DAYS = 7;

/** The rest timer's length when a workout's exercise doesn't say. */
export const DEFAULT_REST_SECONDS = 90;
export const MIN_REST_SECONDS = 15;
export const MAX_REST_SECONDS = 600;

/** A workout holds at most this many exercises (Miller's law, with room). */
export const MAX_EXERCISES_PER_WORKOUT = 20;
export const MAX_TARGET_SETS = 10;
export const MAX_TARGET_REPS = 100;
/** The most sets of one exercise in a session (ft_sets.set_number). */
export const MAX_SET_NUMBER = 30;
export const MAX_REPS = 200;
export const MAX_WEIGHT_KG = 1000;

export interface Exercise {
  id: string;
  name: string;
  /** Epoch ms; an archived exercise is out of the pickers but keeps its history. */
  archivedAt: number | null;
}

export interface Workout {
  id: string;
  /** "Push". */
  name: string;
  archivedAt: number | null;
}

/** An exercise in a workout, with its targets. */
export interface WorkoutExercise {
  id: string;
  workoutId: string;
  exerciseId: string;
  position: number;
  targetSets: number;
  /** 8, or the low end of 8–12. */
  repsLow: number;
  /** The high end of a range; null for a fixed count. */
  repsHigh: number | null;
  targetWeightKg: number | null;
  restSeconds: number;
}

/** A workout on a day of the week. A weekday with none is a rest day. */
export interface SplitDay {
  /** ISO: 1 is Monday, 7 Sunday. */
  weekday: number;
  workoutId: string;
  /** "18:00", India time, or null. */
  usualTime: string | null;
}

export interface Split {
  exercises: Exercise[];
  workouts: Workout[];
  /** Every workout's exercises, in position order. */
  workoutExercises: WorkoutExercise[];
  days: SplitDay[];
}

export const SESSION_STATUSES = ["open", "done", "skipped"] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

export interface LoggedSet {
  id: string;
  sessionId: string;
  exerciseId: string;
  setNumber: number;
  reps: number;
  /** Null: no weight (a bodyweight set). */
  weightKg: number | null;
  /** Epoch ms. */
  loggedAt: number;
}

/** A workout on an India-time day, with its sets in set order. */
export interface Session {
  id: string;
  /** "YYYY-MM-DD", India time. */
  day: string;
  workoutId: string;
  status: SessionStatus;
  finishedAt: number | null;
  sets: LoggedSet[];
}

/** A set with the day its session counts for: what progress goes by. */
export interface DatedSet extends LoggedSet {
  day: string;
}

/** The active ones (not archived), in their order. */
export const active = <T extends { archivedAt: number | null }>(items: readonly T[]): T[] =>
  items.filter((item) => item.archivedAt === null);
