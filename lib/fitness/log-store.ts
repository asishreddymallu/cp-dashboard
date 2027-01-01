import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseReason } from "@/lib/supabase/reason";
import { NO_SECRET_KEY, answer, first, type Found, type Written } from "@/lib/supabase/written";
import type { SessionStatus } from "./model";

/*
 * Sessions' and sets' writes (ft_sessions, ft_sets), made with the secret
 * key after the owner check (lib/fitness/log-change.ts), and the reads a
 * change makes first.
 */

/** A session as a change needs it: its day, its state and how many sets it has. */
export interface SessionFound {
  id: string;
  day: string;
  status: SessionStatus;
  sets: number;
}

export interface SetRow {
  session_id: string;
  exercise_id: string;
  set_number: number;
  reps: number;
  weight_kg: number | null;
  updated_at: string;
}

export interface LogWrites {
  /** The session of a workout on a day, if there is one. */
  sessionOn(day: string, workoutId: string): Promise<Found<{ session: SessionFound | null }>>;
  sessionById(id: string): Promise<Found<{ session: SessionFound | null }>>;
  /** A set's session's day. */
  setDay(id: string): Promise<Found<{ day: string | null }>>;
  insertSession(row: { day: string; workout_id: string; status: SessionStatus; finished_at: string | null }): Promise<Written>;
  updateSession(id: string, changes: { status: SessionStatus; finished_at: string | null; updated_at: string }): Promise<Written>;
  deleteSession(id: string): Promise<Written>;
  /** Logs a set, or writes over the same set of the session (a retry, or an edit). */
  upsertSet(row: SetRow): Promise<Written>;
  deleteSet(id: string): Promise<Written>;
}

type Reply = { data: unknown; error: { message?: string } | null; status: number; count?: number | null };

const refusedRead = (reply: Reply): { ok: false; error: string } | null =>
  reply.error ? { ok: false, error: supabaseReason(reply.error, reply.status) } : null;

/** Writes with `write`, a client holding the secret key; with none, every write says so. */
export function createSupabaseLogWrites(write: SupabaseClient | null): LogWrites {
  if (!write) return noLogWrites();
  const withSets = async (reply: Reply): Promise<Found<{ session: SessionFound | null }>> => {
    const refused = refusedRead(reply);
    if (refused) return refused;
    const row = reply.data as { id: string; day: string; status: SessionStatus } | null;
    if (row === null) return { ok: true, session: null };
    const sets = await write.from("ft_sets").select("id", { count: "exact", head: true }).eq("session_id", row.id);
    return refusedRead(sets) ?? { ok: true, session: { ...row, sets: sets.count ?? 0 } };
  };
  return {
    sessionOn: async (day, workoutId) =>
      withSets(await write.from("ft_sessions").select("id, day, status").eq("day", day).eq("workout_id", workoutId).maybeSingle()),
    sessionById: async (id) => withSets(await write.from("ft_sessions").select("id, day, status").eq("id", id).maybeSingle()),
    async setDay(id) {
      const reply = await write.from("ft_sets").select("id, ft_sessions(day)").eq("id", id).maybeSingle();
      const refused = refusedRead(reply);
      if (refused) return refused;
      const session = (reply.data as { ft_sessions: { day: string } | null } | null)?.ft_sessions ?? null;
      return { ok: true, day: session?.day ?? null };
    },
    insertSession: async (row) => answer(await write.from("ft_sessions").insert(row).select("id").single()),
    updateSession: async (id, changes) => first(await write.from("ft_sessions").update(changes).eq("id", id).select("id")),
    deleteSession: async (id) => first(await write.from("ft_sessions").delete().eq("id", id).select("id")),
    upsertSet: async (row) =>
      answer(await write.from("ft_sets").upsert(row, { onConflict: "session_id,exercise_id,set_number" }).select("id").single()),
    deleteSet: async (id) => first(await write.from("ft_sets").delete().eq("id", id).select("id")),
  };
}

function noLogWrites(): LogWrites {
  const none = async (): Promise<Written> => ({ ok: false, error: NO_SECRET_KEY, constraint: null });
  const unread = async () => ({ ok: false as const, error: NO_SECRET_KEY });
  return {
    sessionOn: unread,
    sessionById: unread,
    setDay: unread,
    insertSession: none,
    updateSession: none,
    deleteSession: none,
    upsertSet: none,
    deleteSet: none,
  };
}
