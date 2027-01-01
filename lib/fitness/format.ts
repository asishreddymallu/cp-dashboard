import { ISO_WEEKDAY_NAMES } from "@/lib/date";
import { formatEstimate } from "@/lib/planner/estimate";
import type { WorkoutExercise } from "./model";
import type { SetLike } from "./progress";

/*
 * Fitness's numbers in words. Built by hand rather than with Intl, as
 * lib/date.ts's are, so the server's HTML and the hydrated page agree.
 */

/** "60", "62.5", "62.25": kilograms with no trailing zeros. */
export function formatKg(kg: number): string {
  return String(Math.round(kg * 100) / 100);
}

/** "93.3": an estimated 1RM, to the tenth. */
export function formatE1rm(kg: number): string {
  return (Math.round(kg * 10) / 10).toFixed(1);
}

/** "8,420": thousands with commas. */
export function formatThousands(value: number): string {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** "60 kg × 10", or "12 reps" for a bodyweight set. */
export function formatSet(set: SetLike): string {
  const reps = `${set.reps} ${set.reps === 1 ? "rep" : "reps"}`;
  return set.weightKg === null ? reps : `${formatKg(set.weightKg)} kg × ${set.reps}`;
}

/** "60×10", or "12" for a bodyweight set: the compact form for a list of sets. */
export function formatSetShort(set: SetLike): string {
  return set.weightKg === null ? String(set.reps) : `${formatKg(set.weightKg)}×${set.reps}`;
}

/** "8", or "8–12" for a range. */
export function formatReps(low: number, high: number | null): string {
  return high === null ? String(low) : `${low}–${high}`;
}

/** "45 s", "2 min", "1 min 30 s". */
export function formatRest(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const left = seconds % 60;
  if (minutes === 0) return `${left} s`;
  return left === 0 ? `${minutes} min` : `${minutes} min ${left} s`;
}

/** "4 × 8–10 · 60 kg · rest 2 min": a workout's exercise's targets. */
export function formatTarget(target: WorkoutExercise): string {
  return [
    `${target.targetSets} × ${formatReps(target.repsLow, target.repsHigh)}`,
    target.targetWeightKg === null ? null : `${formatKg(target.targetWeightKg)} kg`,
    `rest ${formatRest(target.restSeconds)}`,
  ]
    .filter((part) => part !== null)
    .join(" · ");
}

/** "+2.5 kg", "−2.5 kg" (a true minus) or "no change". */
export function formatChange(kg: number): string {
  const rounded = Math.round(kg * 10) / 10;
  if (rounded === 0) return "no change";
  return `${rounded > 0 ? "+" : "−"}${formatE1rm(Math.abs(rounded))} kg`;
}

/** "Monday", "Monday and Thursday", "Monday, Wednesday and Friday" for ISO weekdays. */
export function weekdayList(weekdays: readonly number[]): string {
  const names = weekdays.map((weekday) => ISO_WEEKDAY_NAMES[weekday - 1] ?? "");
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** "52 min", "1 h 5 min": how long a workout took, to the minute (at least 1). */
export function formatDuration(ms: number): string {
  return formatEstimate(Math.max(1, Math.round(ms / 60_000)));
}
