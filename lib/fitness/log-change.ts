import { z } from "zod";
import { dayText, invalid, settle, type Change } from "@/lib/change-result";
import { istDay } from "@/lib/date";
import { MAX_REPS, MAX_SET_NUMBER, MAX_WEIGHT_KG } from "./model";
import type { LogWrites, SessionFound } from "./log-store";
import { inLogWindow } from "./today";

/*
 * Logging workouts (docs/FITNESS-FOOD.md): sets, and finishing, skipping or
 * reopening a workout, on any of the last 7 India-time days. Each checks the
 * owner and validates its input first; the writes use the secret key.
 */

export interface LogChangeDeps {
  isOwner: () => Promise<boolean>;
  writes: LogWrites;
  now: () => Date;
}

const TAG = "[fitness]";
const SIGNED_OUT = "You're signed out. Sign in again to change your workouts.";
const FALLBACK = "That isn't something your workout log can save.";
export const OUT_OF_WINDOW = "Workouts can be logged for today and the 6 days before it only.";
const GONE = "It isn't there any more: reload the page.";
const NOT_A_WORKOUT = "That isn't a workout here.";

const REPS_ERROR = `Reps are 1 to ${MAX_REPS}.`;
const WEIGHT_ERROR = `A weight is above 0 and up to ${MAX_WEIGHT_KG} kg.`;
const day = dayText("That isn't a day.");

const logSetInput = z.object({
  day,
  workoutId: z.uuid({ error: NOT_A_WORKOUT }),
  exerciseId: z.uuid({ error: "That isn't an exercise here." }),
  setNumber: z
    .number()
    .int()
    .min(1, { error: "That isn't a set." })
    .max(MAX_SET_NUMBER, { error: `A workout holds at most ${MAX_SET_NUMBER} sets of one exercise.` }),
  reps: z.number({ error: REPS_ERROR }).int({ error: REPS_ERROR }).min(1, { error: REPS_ERROR }).max(MAX_REPS, { error: REPS_ERROR }),
  weightKg: z.number({ error: WEIGHT_ERROR }).gt(0, { error: WEIGHT_ERROR }).max(MAX_WEIGHT_KG, { error: WEIGHT_ERROR }).nullable(),
});
const dayWorkoutInput = z.object({ day, workoutId: z.uuid({ error: NOT_A_WORKOUT }) });
const idInput = z.object({ id: z.uuid({ error: "That isn't here." }) });

const inWindow = (value: string, deps: LogChangeDeps) => inLogWindow(value, istDay(deps.now().getTime()));

/** Logs a set, or writes over the same set (an edit, or a retry of a double tap). Its workout's session is made if need be. */
export async function logSet(input: unknown, deps: LogChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = logSetInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const { day: on, workoutId, exerciseId, setNumber, reps, weightKg } = parsed.data;
  if (!inWindow(on, deps)) return { ok: false, error: OUT_OF_WINDOW };
  const session = await openSession(on, workoutId, deps);
  if (!session.ok) return session;
  const written = await deps.writes.upsertSet({
    session_id: session.id,
    exercise_id: exerciseId,
    set_number: setNumber,
    reps,
    weight_kg: weightKg === null ? null : Math.round(weightKg * 100) / 100,
    updated_at: deps.now().toISOString(),
  });
  return settle(written, TAG, (constraint) =>
    constraint === "ft_sets_exercise_id_fkey" ? "That exercise isn't there any more: reload the page." : null,
  );
}

/** Deletes a logged set, on a day still in the window. */
export async function deleteSet(input: unknown, deps: LogChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = idInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const found = await deps.writes.setDay(parsed.data.id);
  if (!found.ok) return { ok: false, error: `Couldn't read the set: ${found.error}` };
  if (found.day === null) return { ok: false, error: GONE };
  if (!inWindow(found.day, deps)) return { ok: false, error: OUT_OF_WINDOW };
  return settle(await deps.writes.deleteSet(parsed.data.id), TAG);
}

/** Starts a workout on a day (another than the week's, say) before any set: an open session. */
export async function startWorkout(input: unknown, deps: LogChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = dayWorkoutInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  if (!inWindow(parsed.data.day, deps)) return { ok: false, error: OUT_OF_WINDOW };
  return openSession(parsed.data.day, parsed.data.workoutId, deps);
}

/** Marks a workout done, now. It needs a set. */
export async function finishSession(input: unknown, deps: LogChangeDeps): Promise<Change> {
  return withSession(input, deps, async (session) => {
    if (session.sets === 0) return { ok: false, error: "Log a set first, or skip the day." };
    const now = deps.now().toISOString();
    return settle(await deps.writes.updateSession(session.id, { status: "done", finished_at: now, updated_at: now }), TAG);
  });
}

/** Opens a finished or skipped workout again. */
export async function reopenSession(input: unknown, deps: LogChangeDeps): Promise<Change> {
  return withSession(input, deps, async (session) =>
    settle(await deps.writes.updateSession(session.id, { status: "open", finished_at: null, updated_at: deps.now().toISOString() }), TAG),
  );
}

/** Takes away a workout with no sets: a skip (its Undo), or one started by mistake. */
export async function discardSession(input: unknown, deps: LogChangeDeps): Promise<Change> {
  return withSession(input, deps, async (session) => {
    if (session.sets > 0) return { ok: false, error: "It has sets logged: delete them first." };
    return settle(await deps.writes.deleteSession(session.id), TAG);
  });
}

/** Skips a day's workout. Once sets are logged it can only be finished. */
export async function skipDay(input: unknown, deps: LogChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = dayWorkoutInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const { day: on, workoutId } = parsed.data;
  if (!inWindow(on, deps)) return { ok: false, error: OUT_OF_WINDOW };
  const skip = async (session: SessionFound): Promise<Change> => {
    if (session.sets > 0) return { ok: false, error: "You've logged sets: finish it instead." };
    return settle(await deps.writes.updateSession(session.id, { status: "skipped", finished_at: null, updated_at: deps.now().toISOString() }), TAG);
  };
  const found = await deps.writes.sessionOn(on, workoutId);
  if (!found.ok) return { ok: false, error: `Couldn't read the workout: ${found.error}` };
  if (found.session) return skip(found.session);
  const inserted = await deps.writes.insertSession({ day: on, workout_id: workoutId, status: "skipped", finished_at: null });
  if (inserted.ok || inserted.constraint !== "ft_sessions_once_a_day") return settle(inserted, TAG, explainSession);
  // Another request made it in between: skip that one.
  const again = await deps.writes.sessionOn(on, workoutId);
  return again.ok && again.session ? skip(again.session) : settle(inserted, TAG, explainSession);
}

/** The open session of a workout on a day: the one there is (a skipped one opens again), or a new one. */
async function openSession(on: string, workoutId: string, deps: LogChangeDeps): Promise<Change> {
  const found = await deps.writes.sessionOn(on, workoutId);
  if (!found.ok) return { ok: false, error: `Couldn't read the workout: ${found.error}` };
  if (found.session) {
    if (found.session.status !== "skipped") return { ok: true, id: found.session.id };
    return settle(await deps.writes.updateSession(found.session.id, { status: "open", finished_at: null, updated_at: deps.now().toISOString() }), TAG);
  }
  const inserted = await deps.writes.insertSession({ day: on, workout_id: workoutId, status: "open", finished_at: null });
  if (inserted.ok || inserted.constraint !== "ft_sessions_once_a_day") return settle(inserted, TAG, explainSession);
  // Two sets logged at once both found no session: use the one the other made.
  const again = await deps.writes.sessionOn(on, workoutId);
  return again.ok && again.session ? { ok: true, id: again.session.id } : settle(inserted, TAG, explainSession);
}

const explainSession = (constraint: string) =>
  constraint === "ft_sessions_workout_id_fkey" ? "That workout isn't there any more: reload the page." : null;

/** Reads the session `input` names and runs `change` on it, if its day is in the window. */
async function withSession(input: unknown, deps: LogChangeDeps, change: (session: SessionFound) => Promise<Change>): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = idInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const found = await deps.writes.sessionById(parsed.data.id);
  if (!found.ok) return { ok: false, error: `Couldn't read the workout: ${found.error}` };
  if (found.session === null) return { ok: false, error: GONE };
  if (!inWindow(found.session.day, deps)) return { ok: false, error: OUT_OF_WINDOW };
  return change(found.session);
}
