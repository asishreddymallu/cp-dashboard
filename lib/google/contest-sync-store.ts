import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CF_PLATFORM } from "@/lib/codeforces/rows";
import type { PlannerContest } from "@/lib/planner/contests";
import { buildPlannerContests, CONTEST_COLUMNS, PLAN_COLUMNS, TYPE_COLUMNS } from "@/lib/planner/contests-load";
import { supabaseReason, writeFailure } from "@/lib/supabase/reason";
import type { ContestMapping } from "./contest-calendar-rules";
import type { Stored } from "./store";

/*
 * What the calendar sync needs for Codeforces rounds: each round's event
 * (pl_contest_events, the server's only), the rounds with whether they're in
 * the Planner, and the Skip a delete in Google means. With the secret key.
 */

export interface ContestSyncStore {
  contestMappings(): Promise<Stored<ContestMapping[]>>;
  saveContestMapping(mapping: ContestMapping, at: Date): Promise<Stored<null>>;
  deleteContestMapping(contestId: string): Promise<Stored<null>>;
  /** Rounds starting from `since`, and those with ids `ids` whenever they start, each with whether it's in the Planner. */
  plannerContests(ids: readonly string[], since: number): Promise<Stored<PlannerContest[]>>;
  /** Your Skip on a round: what deleting its event in Google means. */
  skipContest(contestId: string, at: Date): Promise<Stored<null>>;
}

const NO_SECRET_KEY = "The server has no SUPABASE_SECRET_KEY, so Google can't be synced.";
const iso = (at: number) => new Date(at).toISOString();

type Reply = { data: unknown; error: { message?: string } | null; status: number };

function done(reply: { error: { message?: string } | null; status: number }): Stored<null> {
  const failure = writeFailure(reply);
  return failure === null ? { ok: true, value: null } : { ok: false, error: failure };
}

function refusal(...replies: Reply[]): Stored<never> | null {
  const refused = replies.find((reply) => reply.error);
  return refused?.error ? { ok: false, error: supabaseReason(refused.error, refused.status) } : null;
}

/** The store, on `client` holding the secret key; with none, every call says so. */
export function createSupabaseContestSyncStore(client: SupabaseClient | null): ContestSyncStore {
  if (!client) {
    const none = async () => ({ ok: false as const, error: NO_SECRET_KEY });
    return { contestMappings: none, saveContestMapping: none, deleteContestMapping: none, plannerContests: none, skipContest: none };
  }
  return {
    async contestMappings() {
      const reply = await client.from("pl_contest_events").select("contest_id, event_id, etag, start_at, end_at, fingerprint, event_updated_at");
      if (reply.error) return { ok: false, error: supabaseReason(reply.error, reply.status) };
      return {
        ok: true,
        value: ((reply.data as Record<string, unknown>[] | null) ?? []).map((row) => ({
          contestId: String(row.contest_id),
          eventId: String(row.event_id),
          etag: (row.etag as string | null) ?? null,
          start: Date.parse(String(row.start_at)),
          end: Date.parse(String(row.end_at)),
          fingerprint: String(row.fingerprint),
          eventUpdatedAt: Date.parse(String(row.event_updated_at)),
        })),
      };
    },
    saveContestMapping: async (mapping, at) =>
      done(
        await client.from("pl_contest_events").upsert(
          {
            contest_id: mapping.contestId,
            event_id: mapping.eventId,
            etag: mapping.etag?.slice(0, 256) ?? null,
            start_at: iso(mapping.start),
            end_at: iso(mapping.end),
            fingerprint: mapping.fingerprint.slice(0, 600),
            event_updated_at: iso(mapping.eventUpdatedAt),
            synced_at: at.toISOString(),
          },
          { onConflict: "contest_id" },
        ),
      ),
    deleteContestMapping: async (contestId) => done(await client.from("pl_contest_events").delete().eq("contest_id", contestId)),
    async plannerContests(ids, since) {
      const none = Promise.resolve({ data: [], error: null, status: 200 });
      const [recent, named, plans, types] = await Promise.all([
        client.from("cp_contests").select(CONTEST_COLUMNS).eq("platform", CF_PLATFORM).gte("start_at", iso(since)),
        ids.length === 0 ? none : client.from("cp_contests").select(CONTEST_COLUMNS).eq("platform", CF_PLATFORM).in("contest_id", [...ids]),
        client.from("pl_contest_plans").select(PLAN_COLUMNS),
        client.from("pl_contest_types").select(TYPE_COLUMNS),
      ]);
      const refused = refusal(recent, named, plans, types);
      if (refused) return refused;
      const rows = new Map(
        [...((recent.data as { contest_id: string }[] | null) ?? []), ...((named.data as { contest_id: string }[] | null) ?? [])].map((row) => [row.contest_id, row]),
      );
      const built = buildPlannerContests([...rows.values()], plans.data, types.data);
      return built.ok ? { ok: true, value: built.contests } : built;
    },
    skipContest: async (contestId, at) =>
      done(
        await client
          .from("pl_contest_plans")
          .upsert({ contest_id: contestId, decision: "skip", decided_at: at.toISOString() }, { onConflict: "contest_id" }),
      ),
  };
}
