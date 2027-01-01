import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { readAll } from "@/lib/supabase/read-all";
import { supabaseReason } from "@/lib/supabase/reason";
import { SESSION_STATUSES, type DatedSet, type LoggedSet, type Session, type Split } from "./model";

/*
 * Fitness's reads, with the signed-in session (RLS: the owner's only). Rows
 * are checked before they're used; anything unexpected is an error.
 */

export type FitnessLoad<T> = { ok: true; data: T } | { ok: false; error: string };

/** Most sessions a list reads at once. */
const SESSION_LIMIT = 200;

/** A timestamptz as epoch ms. */
const instant = z
  .string()
  .refine((value) => Number.isFinite(Date.parse(value)))
  .transform((value) => Date.parse(value));
/** PostgREST may send a numeric as a string. */
const numeric = z.union([z.number(), z.string()]).transform(Number).refine(Number.isFinite);
/** A time of day, "18:00:00" from Postgres, as "18:00". */
const clock = z
  .string()
  .regex(/^\d{2}:\d{2}(?::\d{2})?$/)
  .transform((value) => value.slice(0, 5));

const named = z.object({ id: z.string(), name: z.string(), archived_at: instant.nullable() });
const targetRow = z.object({
  id: z.string(),
  workout_id: z.string(),
  exercise_id: z.string(),
  position: z.number().int(),
  target_sets: z.number().int(),
  target_reps_low: z.number().int(),
  target_reps_high: z.number().int().nullable(),
  target_weight_kg: numeric.nullable(),
  rest_seconds: z.number().int(),
});
const splitDayRow = z.object({ weekday: z.number().int(), workout_id: z.string(), usual_time: clock.nullable() });
const setRow = z.object({
  id: z.string(),
  session_id: z.string(),
  exercise_id: z.string(),
  set_number: z.number().int(),
  reps: z.number().int(),
  weight_kg: numeric.nullable(),
  logged_at: instant,
});
const sessionRow = z.object({
  id: z.string(),
  day: z.string(),
  workout_id: z.string(),
  status: z.enum(SESSION_STATUSES),
  finished_at: instant.nullable(),
  ft_sets: z.array(setRow),
});
const datedSetRow = setRow.extend({ ft_sessions: z.object({ day: z.string() }) });

const SET_COLUMNS = "id, session_id, exercise_id, set_number, reps, weight_kg, logged_at";
const SESSION_COLUMNS = `id, day, workout_id, status, finished_at, ft_sets(${SET_COLUMNS})`;

type Reply = { data: unknown; error: { message?: string } | null; status: number };

/** The reply's rows checked against `schema`, or why they couldn't be read. */
function checked<T>(what: string, schema: z.ZodType<T>, reply: Reply): FitnessLoad<T> {
  if (reply.error) return { ok: false, error: supabaseReason(reply.error, reply.status) };
  const rows = schema.safeParse(reply.data);
  return rows.success ? { ok: true, data: rows.data } : { ok: false, error: `Supabase returned ${what} in an unexpected shape.` };
}

const toSet = (row: z.infer<typeof setRow>): LoggedSet => ({
  id: row.id,
  sessionId: row.session_id,
  exerciseId: row.exercise_id,
  setNumber: row.set_number,
  reps: row.reps,
  weightKg: row.weight_kg,
  loggedAt: row.logged_at,
});

const toSession = (row: z.infer<typeof sessionRow>): Session => ({
  id: row.id,
  day: row.day,
  workoutId: row.workout_id,
  status: row.status,
  finishedAt: row.finished_at,
  sets: row.ft_sets.map(toSet).sort((a, b) => a.exerciseId.localeCompare(b.exerciseId) || a.setNumber - b.setNumber),
});

/** Every exercise, workout, workout's exercise and weekday: the split, archived ones included. */
export async function loadSplit(supabase: SupabaseClient): Promise<FitnessLoad<Split>> {
  const [exercises, workouts, targets, days] = await Promise.all([
    supabase.from("ft_exercises").select("id, name, archived_at").order("name"),
    supabase.from("ft_workouts").select("id, name, archived_at").order("name"),
    supabase
      .from("ft_workout_exercises")
      .select("id, workout_id, exercise_id, position, target_sets, target_reps_low, target_reps_high, target_weight_kg, rest_seconds")
      .order("position")
      .order("created_at"),
    supabase.from("ft_split_days").select("weekday, workout_id, usual_time").order("weekday"),
  ]);
  const exerciseRows = checked("exercises", z.array(named), exercises);
  if (!exerciseRows.ok) return exerciseRows;
  const workoutRows = checked("workouts", z.array(named), workouts);
  if (!workoutRows.ok) return workoutRows;
  const targetRows = checked("workouts' exercises", z.array(targetRow), targets);
  if (!targetRows.ok) return targetRows;
  const dayRows = checked("the week", z.array(splitDayRow), days);
  if (!dayRows.ok) return dayRows;
  return {
    ok: true,
    data: {
      exercises: exerciseRows.data.map((row) => ({ id: row.id, name: row.name, archivedAt: row.archived_at })),
      workouts: workoutRows.data.map((row) => ({ id: row.id, name: row.name, archivedAt: row.archived_at })),
      workoutExercises: targetRows.data.map((row) => ({
        id: row.id,
        workoutId: row.workout_id,
        exerciseId: row.exercise_id,
        position: row.position,
        targetSets: row.target_sets,
        repsLow: row.target_reps_low,
        repsHigh: row.target_reps_high,
        targetWeightKg: row.target_weight_kg,
        restSeconds: row.rest_seconds,
      })),
      days: dayRows.data.map((row) => ({ weekday: row.weekday, workoutId: row.workout_id, usualTime: row.usual_time })),
    },
  };
}

/** The sessions on the India-time days `from` to `to`, with their sets. */
export async function loadSessions(supabase: SupabaseClient, from: string, to: string): Promise<FitnessLoad<Session[]>> {
  const reply = await supabase.from("ft_sessions").select(SESSION_COLUMNS).gte("day", from).lte("day", to).order("day").limit(SESSION_LIMIT);
  const rows = checked("workouts", z.array(sessionRow), reply);
  return rows.ok ? { ok: true, data: rows.data.map(toSession) } : rows;
}

/** The latest `limit` sessions, newest first, with their sets. */
export async function loadRecentSessions(supabase: SupabaseClient, limit: number): Promise<FitnessLoad<Session[]>> {
  const reply = await supabase
    .from("ft_sessions")
    .select(SESSION_COLUMNS)
    .order("day", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(Math.min(limit, SESSION_LIMIT));
  const rows = checked("workouts", z.array(sessionRow), reply);
  return rows.ok ? { ok: true, data: rows.data.map(toSession) } : rows;
}

/** Every set of the given exercises (all of them when none are named), with its session's day: progress's history. */
export async function loadLiftSets(supabase: SupabaseClient, exerciseIds?: readonly string[]): Promise<FitnessLoad<DatedSet[]>> {
  if (exerciseIds?.length === 0) return { ok: true, data: [] };
  const reply = await readAll((from, to) => {
    const query = supabase.from("ft_sets").select(`${SET_COLUMNS}, ft_sessions(day)`);
    return (exerciseIds ? query.in("exercise_id", [...exerciseIds]) : query).order("id").range(from, to);
  });
  const rows = checked("sets", z.array(datedSetRow), reply);
  return rows.ok ? { ok: true, data: rows.data.map((row) => ({ ...toSet(row), day: row.ft_sessions.day })) } : rows;
}
