import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { CF_PLATFORM } from "@/lib/codeforces/rows";
import { SYNC_RESOURCES, type SyncResource } from "@/lib/codeforces/store";
import { istWeekStart } from "@/lib/date";
import { supabaseReason } from "@/lib/supabase/reason";
import { currentStreak } from "./stats";

/** More days than any streak this dashboard will see. */
const ACCEPTED_DAYS_LIMIT = 1_000;

export interface SyncFailure {
  resource: SyncResource;
  error: string;
}

export interface TodayStats {
  /** The rating after the latest rated contest, and that contest's change; null while unrated. */
  rating: { value: number; change: number } | null;
  streakDays: number;
  solvedThisWeek: number;
  /** The last complete sync (ISO), or null before the first. */
  lastSyncedAt: string | null;
  /** Whether each source has synced at least once: until then its tile shows a dash. */
  synced: { rating: boolean; submissions: boolean };
  /** Resources whose latest run failed, in sync order. */
  failures: SyncFailure[];
}

export type TodayLoad = { ok: true; stats: TodayStats } | { ok: false; error: string };

const ratingRowsSchema = z.array(
  z.object({ old_rating: z.number().int(), new_rating: z.number().int() }),
);
const dayRowsSchema = z.array(z.object({ day: z.string() }));
const solvedRowsSchema = z.array(z.object({ problem_id: z.string() }));
const accountRowsSchema = z.array(z.object({ last_synced_at: z.string().nullable() }));
const stateRowsSchema = z.array(
  z.object({
    resource: z.string(),
    last_success_at: z.string().nullable(),
    last_error: z.string().nullable(),
  }),
);

/**
 * The Today tiles' figures, read with the signed-in session so RLS applies:
 * only the owner gets rows. `now` (epoch ms) fixes "today" and "this week",
 * both in India time.
 */
export async function loadTodayStats(supabase: SupabaseClient, now: number): Promise<TodayLoad> {
  const [rating, days, solved, account, states] = await Promise.all([
    supabase
      .from("cp_rating_changes")
      .select("old_rating, new_rating")
      .eq("platform", CF_PLATFORM)
      .order("rated_at", { ascending: false })
      .limit(1),
    supabase
      .from("cp_accepted_days")
      .select("day")
      .eq("platform", CF_PLATFORM)
      .order("day", { ascending: false })
      .limit(ACCEPTED_DAYS_LIMIT),
    // The week's rows, counted here: a HEAD count has no body, so a missing
    // view would read as 0 solved and other errors would lose their reason.
    supabase
      .from("cp_solved_problems")
      .select("problem_id")
      .eq("platform", CF_PLATFORM)
      .gte("first_solved_at", istWeekStart(now).toISOString()),
    supabase.from("cp_accounts").select("last_synced_at").eq("platform", CF_PLATFORM),
    supabase
      .from("cp_sync_state")
      .select("resource, last_success_at, last_error")
      .eq("platform", CF_PLATFORM),
  ]);

  const refused = [rating, days, solved, account, states].find((reply) => reply.error);
  if (refused?.error) return failure(supabaseReason(refused.error, refused.status));

  const ratingRows = ratingRowsSchema.safeParse(rating.data);
  const dayRows = dayRowsSchema.safeParse(days.data);
  const solvedRows = solvedRowsSchema.safeParse(solved.data);
  const accountRows = accountRowsSchema.safeParse(account.data);
  const stateRows = stateRowsSchema.safeParse(states.data);
  if (
    !ratingRows.success ||
    !dayRows.success ||
    !solvedRows.success ||
    !accountRows.success ||
    !stateRows.success
  ) {
    return failure("Supabase returned them in an unexpected shape.");
  }

  const latest = ratingRows.data[0];
  const stateOf = new Map(stateRows.data.map((row) => [row.resource, row]));
  return {
    ok: true,
    stats: {
      rating: latest ? { value: latest.new_rating, change: latest.new_rating - latest.old_rating } : null,
      streakDays: currentStreak(
        dayRows.data.map((row) => row.day),
        now,
      ),
      solvedThisWeek: solvedRows.data.length,
      lastSyncedAt: accountRows.data[0]?.last_synced_at ?? null,
      synced: {
        rating: Boolean(stateOf.get("rating")?.last_success_at),
        submissions: Boolean(stateOf.get("submissions")?.last_success_at),
      },
      failures: SYNC_RESOURCES.flatMap((resource) => {
        const error = stateOf.get(resource)?.last_error;
        return error ? [{ resource, error }] : [];
      }),
    },
  };
}

function failure(message: string): TodayLoad {
  console.error("[today] reading the Codeforces stats failed:", message);
  return { ok: false, error: `Couldn't read the Codeforces stats: ${message}` };
}
