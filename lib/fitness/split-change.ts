import { z } from "zod";
import { invalid, settle, timeText, type Change } from "@/lib/change-result";
import { weekdayList } from "./format";
import {
  MAX_EXERCISES_PER_WORKOUT,
  MAX_REST_SECONDS,
  MAX_TARGET_REPS,
  MAX_TARGET_SETS,
  MAX_WEIGHT_KG,
  MIN_REST_SECONDS,
} from "./model";
import type { PlacedExercise, SplitWrites } from "./split-store";

/*
 * Changes to the split (docs/FITNESS-FOOD.md): exercises, workouts and
 * their targets, and the week. Each checks the owner and validates its
 * input first; the writes use the secret key.
 */

export interface SplitChangeDeps {
  isOwner: () => Promise<boolean>;
  writes: SplitWrites;
  now: () => Date;
}

const TAG = "[fitness]";
const SIGNED_OUT = "You're signed out. Sign in again to change your workouts.";
const FALLBACK = "That isn't something your split can save.";
const NOT_AN_EXERCISE = "That isn't an exercise here.";
const NOT_A_WORKOUT = "That isn't a workout here.";

const exerciseName = z
  .string()
  .trim()
  .min(1, { error: "Give the exercise a name, like Bench press." })
  .max(60, { error: "An exercise's name is at most 60 characters." });
const workoutName = z
  .string()
  .trim()
  .min(1, { error: "Give the workout a name, like Push." })
  .max(40, { error: "A workout's name is at most 40 characters." });

const exerciseInput = z.object({ id: z.uuid({ error: NOT_AN_EXERCISE }).nullable(), name: exerciseName });
const workoutInput = z.object({ id: z.uuid({ error: NOT_A_WORKOUT }).nullable(), name: workoutName });
const archiveInput = z.object({ id: z.uuid({ error: "That isn't here." }), archived: z.boolean() });
const idInput = z.object({ id: z.uuid({ error: "That isn't here." }) });

const SETS_ERROR = `Sets are 1 to ${MAX_TARGET_SETS}.`;
const REPS_ERROR = `Reps are 1 to ${MAX_TARGET_REPS}.`;
const WEIGHT_ERROR = `A weight is above 0 and up to ${MAX_WEIGHT_KG} kg.`;
const REST_ERROR = `Rest is ${MIN_REST_SECONDS} seconds to ${MAX_REST_SECONDS / 60} minutes.`;

const workoutExerciseInput = z
  .object({
    id: z.uuid({ error: "That isn't an exercise in a workout here." }).nullable(),
    workoutId: z.uuid({ error: NOT_A_WORKOUT }),
    exerciseName,
    targetSets: z.number({ error: SETS_ERROR }).int({ error: SETS_ERROR }).min(1, { error: SETS_ERROR }).max(MAX_TARGET_SETS, { error: SETS_ERROR }),
    repsLow: z.number({ error: REPS_ERROR }).int({ error: REPS_ERROR }).min(1, { error: REPS_ERROR }).max(MAX_TARGET_REPS, { error: REPS_ERROR }),
    repsHigh: z.number({ error: REPS_ERROR }).int({ error: REPS_ERROR }).min(1, { error: REPS_ERROR }).max(MAX_TARGET_REPS, { error: REPS_ERROR }).nullable(),
    targetWeightKg: z.number({ error: WEIGHT_ERROR }).gt(0, { error: WEIGHT_ERROR }).max(MAX_WEIGHT_KG, { error: WEIGHT_ERROR }).nullable(),
    restSeconds: z.number({ error: REST_ERROR }).int({ error: REST_ERROR }).min(MIN_REST_SECONDS, { error: REST_ERROR }).max(MAX_REST_SECONDS, { error: REST_ERROR }),
  })
  .refine((input) => input.repsHigh === null || input.repsHigh > input.repsLow, {
    error: "A range ends above where it starts, like 8–12.",
  });

const moveInput = z.object({
  id: z.uuid({ error: "That isn't an exercise in a workout here." }),
  direction: z.enum(["up", "down"], { error: "Move it up or down." }),
});

const splitDayInput = z.object({
  weekday: z.number().int().min(1, { error: "Weekdays are Monday to Sunday." }).max(7, { error: "Weekdays are Monday to Sunday." }),
  workoutId: z.uuid({ error: NOT_A_WORKOUT }).nullable(),
  usualTime: timeText("A time is hours and minutes, like 18:00.").nullable(),
});

/** Adds an exercise, or renames one. */
export async function saveExercise(input: unknown, deps: SplitChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = exerciseInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const { id, name } = parsed.data;
  const written = id === null ? await deps.writes.insertExercise({ name }) : await deps.writes.updateExercise(id, { name, updated_at: deps.now().toISOString() });
  return settle(written, TAG, (constraint) => (constraint === "ft_exercises_name_active" ? `You have an exercise called ${name} already.` : null));
}

/**
 * Archives an exercise that's in no workout (out of the pickers; its history
 * stays), or brings it back. One still in a workout would be matched by name
 * as a new exercise when that workout is next edited, splitting its history.
 */
export async function setExerciseArchived(input: unknown, deps: SplitChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = archiveInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  if (parsed.data.archived) {
    const holds = await deps.writes.exerciseHolds(parsed.data.id);
    if (!holds.ok) return { ok: false, error: `Couldn't check the exercise: ${holds.error}` };
    if (holds.workouts > 0) return { ok: false, error: `${holds.name ?? "This exercise"} is in a workout: take it out of the workout first.` };
  }
  const now = deps.now().toISOString();
  const written = await deps.writes.updateExercise(parsed.data.id, { archived_at: parsed.data.archived ? now : null, updated_at: now });
  return settle(written, TAG, (constraint) =>
    constraint === "ft_exercises_name_active" ? "Another active exercise has this name: rename one of them first." : null,
  );
}

/** Deletes an exercise nothing hangs off; one with sets or in a workout says so and stays. */
export async function deleteExercise(input: unknown, deps: SplitChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = idInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const holds = await deps.writes.exerciseHolds(parsed.data.id);
  if (!holds.ok) return { ok: false, error: `Couldn't check the exercise: ${holds.error}` };
  const name = holds.name ?? "This exercise";
  if (holds.sets > 0) return { ok: false, error: `${name} has logged sets: archive it to keep its history.` };
  if (holds.workouts > 0) return { ok: false, error: `${name} is in a workout: take it out of the workout first.` };
  return settle(await deps.writes.deleteExercise(parsed.data.id), TAG, (constraint) =>
    constraint === "ft_sets_exercise_id_fkey"
      ? `${name} has logged sets: archive it to keep its history.`
      : constraint === "ft_workout_exercises_exercise_id_fkey"
        ? `${name} is in a workout: take it out of the workout first.`
        : null,
  );
}

/** Adds a workout, or renames one. */
export async function saveWorkout(input: unknown, deps: SplitChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = workoutInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const { id, name } = parsed.data;
  const written = id === null ? await deps.writes.insertWorkout({ name }) : await deps.writes.updateWorkout(id, { name, updated_at: deps.now().toISOString() });
  return settle(written, TAG, (constraint) => (constraint === "ft_workouts_name_active" ? `You have a workout called ${name} already.` : null));
}

/** Archives a workout that isn't on the week (its sessions stay), or brings it back. */
export async function setWorkoutArchived(input: unknown, deps: SplitChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = archiveInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  if (parsed.data.archived) {
    const holds = await deps.writes.workoutHolds(parsed.data.id);
    if (!holds.ok) return { ok: false, error: `Couldn't check the workout: ${holds.error}` };
    if (holds.weekdays.length > 0) return { ok: false, error: onTheWeek(holds.name, holds.weekdays) };
  }
  const now = deps.now().toISOString();
  const written = await deps.writes.updateWorkout(parsed.data.id, { archived_at: parsed.data.archived ? now : null, updated_at: now });
  return settle(written, TAG, (constraint) =>
    constraint === "ft_workouts_name_active" ? "Another active workout has this name: rename one of them first." : null,
  );
}

/** Deletes a workout with no sessions that isn't on the week, and its exercise list. */
export async function deleteWorkout(input: unknown, deps: SplitChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = idInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const holds = await deps.writes.workoutHolds(parsed.data.id);
  if (!holds.ok) return { ok: false, error: `Couldn't check the workout: ${holds.error}` };
  const name = holds.name ?? "This workout";
  if (holds.weekdays.length > 0) return { ok: false, error: onTheWeek(holds.name, holds.weekdays) };
  if (holds.sessions > 0) return { ok: false, error: `${name} has workouts logged: archive it to keep them.` };
  return settle(await deps.writes.deleteWorkout(parsed.data.id), TAG, (constraint) =>
    constraint === "ft_split_days_workout_id_fkey"
      ? `${name} is on the week: take it off the week first.`
      : constraint === "ft_sessions_workout_id_fkey"
        ? `${name} has workouts logged: archive it to keep them.`
        : null,
  );
}

const onTheWeek = (name: string | null, weekdays: readonly number[]) =>
  `${name ?? "This workout"} is on ${weekdayList(weekdays)}: take it off the week first.`;

/**
 * Adds an exercise to a workout, or edits one there. The exercise is named:
 * an active one with that name in any case, or a new one.
 */
export async function saveWorkoutExercise(input: unknown, deps: SplitChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = workoutExerciseInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const { id, workoutId, exerciseName: name } = parsed.data;

  const exercise = await findOrAddExercise(name, deps);
  if (!exercise.ok) return exercise;
  const siblings = await deps.writes.workoutExercises(workoutId);
  if (!siblings.ok) return { ok: false, error: `Couldn't read the workout: ${siblings.error}` };
  const others = siblings.rows.filter((row) => row.id !== id);
  if (others.some((row) => row.exercise_id === exercise.id)) return { ok: false, error: `${name} is in this workout already.` };
  if (id === null && others.length >= MAX_EXERCISES_PER_WORKOUT) {
    return { ok: false, error: `A workout holds at most ${MAX_EXERCISES_PER_WORKOUT} exercises.` };
  }

  const targets = {
    exercise_id: exercise.id,
    target_sets: parsed.data.targetSets,
    target_reps_low: parsed.data.repsLow,
    target_reps_high: parsed.data.repsHigh,
    target_weight_kg: parsed.data.targetWeightKg === null ? null : Math.round(parsed.data.targetWeightKg * 100) / 100,
    rest_seconds: parsed.data.restSeconds,
  };
  // After the last, and never past the count: a tie with a gap left behind still lists it last (by created_at).
  const position = Math.min(others.reduce((last, row) => Math.max(last, row.position), 0) + 1, others.length + 1);
  const written =
    id === null
      ? await deps.writes.insertWorkoutExercise({ workout_id: workoutId, position, ...targets })
      : await deps.writes.updateWorkoutExercise(id, { ...targets, updated_at: deps.now().toISOString() });
  return settle(written, TAG, (constraint) =>
    constraint === "ft_workout_exercises_workout_id_fkey" ? "That workout isn't there any more: reload the page." : null,
  );
}

/** The active exercise with this name, in any case, or a new one. */
async function findOrAddExercise(name: string, deps: SplitChangeDeps): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const match = async () => {
    const found = await deps.writes.activeExercises();
    if (!found.ok) return found;
    return { ok: true as const, id: found.rows.find((row) => row.name.toLowerCase() === name.toLowerCase())?.id ?? null };
  };
  const existing = await match();
  if (!existing.ok) return { ok: false, error: `Couldn't read your exercises: ${existing.error}` };
  if (existing.id !== null) return { ok: true, id: existing.id };
  const added = await deps.writes.insertExercise({ name });
  if (added.ok) return added;
  // Another request added it in between: use that one.
  if (added.constraint === "ft_exercises_name_active") {
    const again = await match();
    if (again.ok && again.id !== null) return { ok: true, id: again.id };
  }
  return settle(added, TAG) as { ok: false; error: string };
}

/** Moves a workout's exercise one place up or down; at the end, it stays. */
export async function moveWorkoutExercise(input: unknown, deps: SplitChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = moveInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const found = await deps.writes.workoutExercise(parsed.data.id);
  if (!found.ok) return { ok: false, error: `Couldn't read the workout: ${found.error}` };
  if (found.row === null) return { ok: false, error: "It isn't there any more: reload the page." };
  const siblings = await deps.writes.workoutExercises(found.row.workout_id);
  if (!siblings.ok) return { ok: false, error: `Couldn't read the workout: ${siblings.error}` };

  const order = [...siblings.rows];
  const from = order.findIndex((row) => row.id === parsed.data.id);
  const to = from + (parsed.data.direction === "up" ? -1 : 1);
  if (from < 0 || to < 0 || to >= order.length) return { ok: true, id: parsed.data.id };
  [order[from], order[to]] = [order[to] as PlacedExercise, order[from] as PlacedExercise];
  return renumber(order, parsed.data.id, deps);
}

/** Takes an exercise out of a workout (its logged sets stay), then numbers the rest 1, 2, 3 … again. */
export async function removeWorkoutExercise(input: unknown, deps: SplitChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = idInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const found = await deps.writes.workoutExercise(parsed.data.id);
  if (!found.ok) return { ok: false, error: `Couldn't read the workout: ${found.error}` };
  if (found.row === null) return { ok: false, error: "It isn't there any more: reload the page." };
  const removed = await deps.writes.deleteWorkoutExercise(parsed.data.id);
  if (!removed.ok) return settle(removed, TAG);
  // Without this, positions would only grow as exercises come and go, past the database's 50.
  const siblings = await deps.writes.workoutExercises(found.row.workout_id);
  if (!siblings.ok) return { ok: false, error: `Removed, but couldn't renumber the rest: ${siblings.error}` };
  return renumber(siblings.rows, parsed.data.id, deps);
}

/** Numbers a workout's exercises 1, 2, 3 … in `order`: writes only the rows whose place changed, which fixes any ties too. */
async function renumber(order: readonly PlacedExercise[], id: string, deps: SplitChangeDeps): Promise<Change> {
  const now = deps.now().toISOString();
  for (const [index, row] of order.entries()) {
    if (row.position === index + 1) continue;
    const written = await deps.writes.updateWorkoutExercise(row.id, { position: index + 1, updated_at: now });
    if (!written.ok) return settle(written, TAG);
  }
  return { ok: true, id };
}

/** Puts a workout on a weekday, with a usual time, or makes the day a rest day (no workout). */
export async function setSplitDay(input: unknown, deps: SplitChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = splitDayInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const { weekday, workoutId, usualTime } = parsed.data;
  if (workoutId === null) return settle(await deps.writes.clearSplitDay(weekday), TAG);
  const holds = await deps.writes.workoutHolds(workoutId);
  if (!holds.ok) return { ok: false, error: `Couldn't check the workout: ${holds.error}` };
  if (holds.name === null) return { ok: false, error: "That workout isn't there any more: reload the page." };
  if (holds.archived) return { ok: false, error: `${holds.name} is archived: restore it first.` };
  const written = await deps.writes.setSplitDay({ weekday, workout_id: workoutId, usual_time: usualTime, updated_at: deps.now().toISOString() });
  return settle(written, TAG, (constraint) =>
    constraint === "ft_split_days_workout_id_fkey" ? "That workout isn't there any more: reload the page." : null,
  );
}
