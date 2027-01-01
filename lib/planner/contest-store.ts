import type { SupabaseClient } from "@supabase/supabase-js";
import { writeFailure } from "@/lib/supabase/reason";
import type { ContestPlanWrites, Saved } from "./contest-change";
import { NOT_THERE } from "./store";

const NO_SECRET_KEY = "The server has no SUPABASE_SECRET_KEY, so nothing can be saved.";

/** pl_contest_plans and pl_contest_types, written with `write`, a client holding the secret key. */
export function createSupabaseContestPlanWrites(write: SupabaseClient | null): ContestPlanWrites {
  return {
    async setDecision(contestId, decision, at) {
      if (!write) return { ok: false, error: NO_SECRET_KEY };
      const reply =
        decision === null
          ? await write.from("pl_contest_plans").delete().eq("contest_id", contestId)
          : await write.from("pl_contest_plans").upsert({ contest_id: contestId, decision, decided_at: at }, { onConflict: "contest_id" });
      return saved(reply);
    },
    async setTypeIncluded(roundType, included) {
      if (!write) return { ok: false, error: NO_SECRET_KEY };
      const reply = await write.from("pl_contest_types").update({ included }).eq("round_type", roundType).select("round_type");
      const failed = saved(reply);
      if (!failed.ok) return failed;
      return Array.isArray(reply.data) && reply.data.length > 0 ? { ok: true } : { ok: false, error: NOT_THERE };
    },
  };
}

function saved(reply: { error: { message?: string } | null; status: number }): Saved {
  const failure = writeFailure(reply);
  return failure === null ? { ok: true } : { ok: false, error: failure };
}
