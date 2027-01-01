import { shiftDay } from "@/lib/date";
import type { DatedSet, Exercise } from "./model";

/*
 * Progress per lift (docs/FITNESS-FOOD.md): the estimated 1RM, the best set
 * and the volume, worked out here from the logged sets, never stored.
 */

/** Past this many reps an estimated 1RM means little, with any formula: such sets get none. */
export const E1RM_MAX_REPS = 12;
/** "Change over 4 weeks" compares with the last session at least this many days earlier. */
export const CHANGE_WINDOW_DAYS = 28;

/** What the maths reads of a set. */
export interface SetLike {
  weightKg: number | null;
  reps: number;
}

/**
 * Epley's estimated one-rep max: w × (1 + r/30), written as w × (30 + r) / 30
 * so equal estimates come out exactly equal. One rep is its own 1RM; a set
 * with no weight, or over 12 reps, has none.
 */
export function estimatedOneRepMax(weightKg: number | null, reps: number): number | null {
  if (weightKg === null || reps < 1 || reps > E1RM_MAX_REPS) return null;
  return reps === 1 ? weightKg : (weightKg * (30 + reps)) / 30;
}

/** Reps × kg; a set with no weight adds nothing (body weight isn't kept). */
export function volumeKg(sets: readonly SetLike[]): number {
  return sets.reduce((sum, set) => sum + (set.weightKg === null ? 0 : set.weightKg * set.reps), 0);
}

/**
 * How good a set is, best first: one with an estimate by the estimate, then
 * the heavier weight; a weighted one past 12 reps by its weight, then reps;
 * a bodyweight one by its reps.
 */
function rank(set: SetLike): [number, number, number] {
  const e1rm = estimatedOneRepMax(set.weightKg, set.reps);
  if (e1rm !== null) return [2, e1rm, set.weightKg ?? 0];
  if (set.weightKg !== null) return [1, set.weightKg, set.reps];
  return [0, set.reps, 0];
}

function better(a: SetLike, b: SetLike): boolean {
  const [x, y] = [rank(a), rank(b)];
  for (let index = 0; index < x.length; index += 1) {
    if (x[index] !== y[index]) return (x[index] ?? 0) > (y[index] ?? 0);
  }
  return false;
}

/** Sets in the order they were done: by day, then set number, then when logged. */
export function inOrder<T extends DatedSet>(sets: readonly T[]): T[] {
  return [...sets].sort(
    (a, b) => a.day.localeCompare(b.day) || a.setNumber - b.setNumber || a.loggedAt - b.loggedAt,
  );
}

/** The best set; a tie goes to the earlier one. */
export function bestSet<T extends DatedSet>(sets: readonly T[]): T | null {
  return inOrder(sets).reduce<T | null>((best, set) => (best === null || better(set, best) ? set : best), null);
}

/** The highest estimated 1RM among the sets, or null when none has one. */
export function bestEstimate(sets: readonly SetLike[]): number | null {
  return sets.reduce<number | null>((best, set) => {
    const e1rm = estimatedOneRepMax(set.weightKg, set.reps);
    return e1rm !== null && (best === null || e1rm > best) ? e1rm : best;
  }, null);
}

/** True when `candidate` would be a new best: its estimate beats every earlier set's, and there was one to beat. */
export function beatsBest(candidate: SetLike, earlier: readonly SetLike[]): boolean {
  const e1rm = estimatedOneRepMax(candidate.weightKg, candidate.reps);
  const before = bestEstimate(earlier);
  return e1rm !== null && before !== null && e1rm > before;
}

/** The ids of the sets that were a new best when they were done. */
export function newBestIds(sets: readonly DatedSet[]): ReadonlySet<string> {
  const ids = new Set<string>();
  let best: number | null = null;
  for (const set of inOrder(sets)) {
    const e1rm = estimatedOneRepMax(set.weightKg, set.reps);
    if (e1rm === null) continue;
    if (best !== null && e1rm > best) ids.add(set.id);
    if (best === null || e1rm > best) best = e1rm;
  }
  return ids;
}

/** A lift on one day. */
export interface LiftPoint {
  day: string;
  bestE1rm: number | null;
  topSet: DatedSet;
  volumeKg: number;
  sets: number;
  reps: number;
}

/** One point per day the lift was done, oldest first. */
export function liftSeries(sets: readonly DatedSet[]): LiftPoint[] {
  const byDay = new Map<string, DatedSet[]>();
  for (const set of inOrder(sets)) byDay.set(set.day, [...(byDay.get(set.day) ?? []), set]);
  return [...byDay].flatMap(([day, daySets]) => {
    const topSet = bestSet(daySets);
    if (topSet === null) return [];
    return [
      {
        day,
        bestE1rm: bestEstimate(daySets),
        topSet,
        volumeKg: volumeKg(daySets),
        sets: daySets.length,
        reps: daySets.reduce((sum, set) => sum + set.reps, 0),
      },
    ];
  });
}

/**
 * The latest day's best estimate minus that of the last day at least
 * `days` before it; null when either has no estimate or no day is that old.
 */
export function changeOver(series: readonly LiftPoint[], days = CHANGE_WINDOW_DAYS): number | null {
  const latest = series.at(-1);
  if (!latest || latest.bestE1rm === null) return null;
  const cutoff = shiftDay(latest.day, -days);
  const baseline = series.findLast((point) => point.day <= cutoff && point.bestE1rm !== null);
  return baseline?.bestE1rm == null ? null : latest.bestE1rm - baseline.bestE1rm;
}

/** A lift on the Progress page. */
export interface LiftSummary {
  exercise: Exercise;
  best: DatedSet;
  bestE1rm: number | null;
  change: number | null;
  lastDay: string;
  /** Days it was done. */
  days: number;
}

/** Each exercise with logged sets, the one done most recently first. */
export function liftSummaries(sets: readonly DatedSet[], exercises: readonly Exercise[]): LiftSummary[] {
  const byExercise = new Map<string, DatedSet[]>();
  for (const set of sets) byExercise.set(set.exerciseId, [...(byExercise.get(set.exerciseId) ?? []), set]);
  return exercises
    .flatMap((exercise) => {
      const lift = byExercise.get(exercise.id) ?? [];
      const best = bestSet(lift);
      if (best === null) return [];
      const series = liftSeries(lift);
      return [
        {
          exercise,
          best,
          bestE1rm: bestEstimate(lift),
          change: changeOver(series),
          lastDay: series.at(-1)?.day ?? best.day,
          days: series.length,
        },
      ];
    })
    .sort((a, b) => b.lastDay.localeCompare(a.lastDay) || a.exercise.name.localeCompare(b.exercise.name));
}
