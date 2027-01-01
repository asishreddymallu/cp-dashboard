import {
  DEFAULT_REST_SECONDS,
  MAX_REPS,
  MAX_REST_SECONDS,
  MAX_TARGET_REPS,
  MAX_TARGET_SETS,
  MAX_WEIGHT_KG,
  MIN_REST_SECONDS,
} from "./model";

/*
 * What the fitness forms accept (Postel's law): "60,5" kg, "8-12" or
 * "8–12" reps, "90", "1:30" or "2 min" of rest. The server gets numbers only.
 */

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const DECIMAL = /^\d+(?:[.,]\d{1,2})?$/;

/** A weight in kg, blank for none: "60", "62.5", "62,5". */
export function parseKg(text: string): Parsed<number | null> {
  const value = text.trim();
  if (value === "") return { ok: true, value: null };
  const error = `A weight is a number of kg above 0 and up to ${MAX_WEIGHT_KG}, like 62.5.`;
  if (!DECIMAL.test(value)) return { ok: false, error };
  const kg = Number(value.replace(",", "."));
  return kg > 0 && kg <= MAX_WEIGHT_KG ? { ok: true, value: kg } : { ok: false, error };
}

/** Reps done in a set: a whole number from 1 to 200. */
export function parseSetReps(text: string): Parsed<number> {
  const value = text.trim();
  const reps = /^\d+$/.test(value) ? Number(value) : Number.NaN;
  return reps >= 1 && reps <= MAX_REPS ? { ok: true, value: reps } : { ok: false, error: `Reps are 1 to ${MAX_REPS}.` };
}

/** Target reps: "8", or a range "8-12", "8–12", "8 to 12". */
export function parseTargetReps(text: string): Parsed<{ low: number; high: number | null }> {
  const match = /^(\d+)(?:\s*(?:-|–|—|to)\s*(\d+))?$/.exec(text.trim());
  const error = `Reps are a number like 8, or a range like 8–12, up to ${MAX_TARGET_REPS}.`;
  if (!match) return { ok: false, error };
  const low = Number(match[1]);
  const high = match[2] === undefined ? null : Number(match[2]);
  if (low < 1 || low > MAX_TARGET_REPS || (high !== null && high > MAX_TARGET_REPS)) return { ok: false, error };
  if (high !== null && high <= low) return { ok: false, error: "A range ends above where it starts, like 8–12." };
  return { ok: true, value: { low, high } };
}

/** Target sets: 1 to 10. */
export function parseTargetSets(text: string): Parsed<number> {
  const value = text.trim();
  const sets = /^\d+$/.test(value) ? Number(value) : Number.NaN;
  return sets >= 1 && sets <= MAX_TARGET_SETS
    ? { ok: true, value: sets }
    : { ok: false, error: `Sets are 1 to ${MAX_TARGET_SETS}.` };
}

/** Rest between sets, blank for the default: "90", "90s", "1:30", "2 min", "2m". */
export function parseRest(text: string): Parsed<number> {
  const value = text.trim().toLowerCase();
  if (value === "") return { ok: true, value: DEFAULT_REST_SECONDS };
  const seconds = restSeconds(value);
  return seconds !== null && seconds >= MIN_REST_SECONDS && seconds <= MAX_REST_SECONDS
    ? { ok: true, value: seconds }
    : { ok: false, error: `Rest is ${MIN_REST_SECONDS} seconds to ${MAX_REST_SECONDS / 60} minutes, like 90 or 2:00.` };
}

function restSeconds(value: string): number | null {
  const clock = /^(\d{1,2}):([0-5]\d)$/.exec(value);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  const minutes = /^(\d{1,2})\s*(?:m|min|mins|minutes?)$/.exec(value);
  if (minutes) return Number(minutes[1]) * 60;
  const seconds = /^(\d{1,3})\s*(?:s|sec|secs|seconds?)?$/.exec(value);
  return seconds ? Number(seconds[1]) : null;
}
