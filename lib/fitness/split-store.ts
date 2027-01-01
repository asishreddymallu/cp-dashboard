import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseReason } from "@/lib/supabase/reason";
import { NO_SECRET_KEY, answer, first, type Found, type Written } from "@/lib/supabase/written";

/*
 * The split's writes (ft_exercises, ft_workouts, ft_workout_exercises,
 * ft_split_days), made with the secret key after the owner check
 * (lib/fitness/split-change.ts), and the reads a change makes first.
 */

export interface WorkoutExerciseRow {
  workout_id: string;
  exercise_id: string;
  position: number;
  target_sets: number;
  target_reps_low: number;
  target_reps_high: number | null;
  target_weight_kg: number | null;
  rest_seconds: number;
}

export interface NamedChanges {
  name?: string;
  archived_at?: string | null;
  updated_at: string;
}

/** A workout's exercise, as far as moving and matching need. */
export interface PlacedExercise {
  id: string;
  workout_id: string;
  exercise_id: string;
  position: number;
}

export interface SplitWrites {
  insertExercise(row: { name: string }): Promise<Written>;
  updateExercise(id: string, changes: NamedChanges): Promise<Written>;
  deleteExercise(id: string): Promise<Written>;
  /** The active exercises: to match a typed name in any case. */
  activeExercises(): Promise<Found<{ rows: { id: string; name: string }[] }>>;
  /** What stops an exercise being deleted: its logged sets and the workouts it's in. */
  exerciseHolds(id: string): Promise<Found<{ name: string | null; sets: number; workouts: number }>>;
  insertWorkout(row: { name: string }): Promise<Written>;
  updateWorkout(id: string, changes: NamedChanges): Promise<Written>;
  deleteWorkout(id: string): Promise<Written>;
  /** A workout's name and archived state, the weekdays it's on, and its sessions. */
  workoutHolds(id: string): Promise<Found<{ name: string | null; archived: boolean; weekdays: number[]; sessions: number }>>;
  /** A workout's exercises, by position. */
  workoutExercises(workoutId: string): Promise<Found<{ rows: PlacedExercise[] }>>;
  workoutExercise(id: string): Promise<Found<{ row: PlacedExercise | null }>>;
  insertWorkoutExercise(row: WorkoutExerciseRow): Promise<Written>;
  updateWorkoutExercise(id: string, changes: Partial<WorkoutExerciseRow> & { updated_at: string }): Promise<Written>;
  deleteWorkoutExercise(id: string): Promise<Written>;
  /** Puts a workout on a weekday (answering with the weekday as the id). */
  setSplitDay(row: { weekday: number; workout_id: string; usual_time: string | null; updated_at: string }): Promise<Written>;
  /** Makes a weekday a rest day; one already is, is fine. */
  clearSplitDay(weekday: number): Promise<Written>;
}

type Reply = { data: unknown; error: { message?: string } | null; status: number; count?: number | null };

const refusedRead = (reply: Reply): { ok: false; error: string } | null =>
  reply.error ? { ok: false, error: supabaseReason(reply.error, reply.status) } : null;

/** Writes with `write`, a client holding the secret key; with none, every write says so. */
export function createSupabaseSplitWrites(write: SupabaseClient | null): SplitWrites {
  if (!write) return noSplitWrites();
  const count = (table: string, column: string, id: string) =>
    write.from(table).select("id", { count: "exact", head: true }).eq(column, id);
  return {
    insertExercise: async (row) => answer(await write.from("ft_exercises").insert(row).select("id").single()),
    updateExercise: async (id, changes) => first(await write.from("ft_exercises").update(changes).eq("id", id).select("id")),
    deleteExercise: async (id) => first(await write.from("ft_exercises").delete().eq("id", id).select("id")),
    async activeExercises() {
      const reply = await write.from("ft_exercises").select("id, name").is("archived_at", null);
      return refusedRead(reply) ?? { ok: true, rows: (reply.data ?? []) as { id: string; name: string }[] };
    },
    async exerciseHolds(id) {
      const [exercise, sets, workouts] = await Promise.all([
        write.from("ft_exercises").select("name").eq("id", id).maybeSingle(),
        count("ft_sets", "exercise_id", id),
        count("ft_workout_exercises", "exercise_id", id),
      ]);
      const refused = [exercise, sets, workouts].map(refusedRead).find((each) => each !== null);
      if (refused) return refused;
      return { ok: true, name: (exercise.data as { name: string } | null)?.name ?? null, sets: sets.count ?? 0, workouts: workouts.count ?? 0 };
    },
    insertWorkout: async (row) => answer(await write.from("ft_workouts").insert(row).select("id").single()),
    updateWorkout: async (id, changes) => first(await write.from("ft_workouts").update(changes).eq("id", id).select("id")),
    deleteWorkout: async (id) => first(await write.from("ft_workouts").delete().eq("id", id).select("id")),
    async workoutHolds(id) {
      const [workout, days, sessions] = await Promise.all([
        write.from("ft_workouts").select("name, archived_at").eq("id", id).maybeSingle(),
        write.from("ft_split_days").select("weekday").eq("workout_id", id).order("weekday"),
        count("ft_sessions", "workout_id", id),
      ]);
      const refused = [workout, days, sessions].map(refusedRead).find((each) => each !== null);
      if (refused) return refused;
      const found = workout.data as { name: string; archived_at: string | null } | null;
      return {
        ok: true,
        name: found?.name ?? null,
        archived: found?.archived_at != null,
        weekdays: ((days.data ?? []) as { weekday: number }[]).map((day) => day.weekday),
        sessions: sessions.count ?? 0,
      };
    },
    async workoutExercises(workoutId) {
      const reply = await write
        .from("ft_workout_exercises")
        .select("id, workout_id, exercise_id, position")
        .eq("workout_id", workoutId)
        .order("position")
        .order("created_at");
      return refusedRead(reply) ?? { ok: true, rows: (reply.data ?? []) as PlacedExercise[] };
    },
    async workoutExercise(id) {
      const reply = await write.from("ft_workout_exercises").select("id, workout_id, exercise_id, position").eq("id", id).maybeSingle();
      return refusedRead(reply) ?? { ok: true, row: (reply.data ?? null) as PlacedExercise | null };
    },
    insertWorkoutExercise: async (row) => answer(await write.from("ft_workout_exercises").insert(row).select("id").single()),
    updateWorkoutExercise: async (id, changes) => first(await write.from("ft_workout_exercises").update(changes).eq("id", id).select("id")),
    deleteWorkoutExercise: async (id) => first(await write.from("ft_workout_exercises").delete().eq("id", id).select("id")),
    async setSplitDay(row) {
      const reply = await write.from("ft_split_days").upsert(row, { onConflict: "weekday" }).select("weekday").single();
      return answer({ ...reply, data: reply.data ? { id: String((reply.data as { weekday: number }).weekday) } : null });
    },
    async clearSplitDay(weekday) {
      const reply = await write.from("ft_split_days").delete().eq("weekday", weekday);
      return answer({ ...reply, data: { id: String(weekday) } });
    },
  };
}

function noSplitWrites(): SplitWrites {
  const none = async (): Promise<Written> => ({ ok: false, error: NO_SECRET_KEY, constraint: null });
  const unread = async () => ({ ok: false as const, error: NO_SECRET_KEY });
  return {
    insertExercise: none,
    updateExercise: none,
    deleteExercise: none,
    activeExercises: unread,
    exerciseHolds: unread,
    insertWorkout: none,
    updateWorkout: none,
    deleteWorkout: none,
    workoutHolds: unread,
    workoutExercises: unread,
    workoutExercise: unread,
    insertWorkoutExercise: none,
    updateWorkoutExercise: none,
    deleteWorkoutExercise: none,
    setSplitDay: none,
    clearSplitDay: none,
  };
}
