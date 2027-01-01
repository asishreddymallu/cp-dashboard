import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { CF_PLATFORM } from "@/lib/codeforces/rows";
import { DAY_MS } from "@/lib/date";
import { ROUND_TYPES, type RoundType } from "@/lib/problems/filters";
import { supabaseReason } from "@/lib/supabase/reason";
import { plannerContest, type PlannerContest } from "./contests";

/** Reach back this far, so a long round that started yesterday still shows while it runs. */
const BEHIND_MS = 2 * DAY_MS;
/** More rounds than Codeforces lists ahead at once. */
const CONTEST_LIMIT = 100;

export interface ContestTypeSetting {
  roundType: RoundType;
  included: boolean;
}

export type PlannerContestsLoad =
  | { ok: true; contests: PlannerContest[]; types: ContestTypeSetting[] }
  | { ok: false; error: string };

const contestRows = z.array(
  z.object({
    contest_id: z.string(),
    name: z.string(),
    start_at: z.string(),
    duration_s: z.number().int(),
    registered: z.boolean().nullable(),
  }),
);
const planRows = z.array(z.object({ contest_id: z.string(), decision: z.enum(["include", "skip"]) }));
const typeRows = z.array(z.object({ round_type: z.enum(ROUND_TYPES), included: z.boolean() }));

/**
 * The Codeforces rounds that haven't ended, soonest first, each with whether
 * it's in the Planner and why; and the round types switched on. Read with
 * the signed-in session, so RLS applies.
 */
export async function loadPlannerContests(supabase: SupabaseClient, now: number): Promise<PlannerContestsLoad> {
  const [contests, plans, types] = await Promise.all([
    supabase
      .from("cp_contests")
      .select("contest_id, name, start_at, duration_s, registered")
      .eq("platform", CF_PLATFORM)
      .gte("start_at", new Date(now - BEHIND_MS).toISOString())
      .order("start_at", { ascending: true })
      .limit(CONTEST_LIMIT),
    supabase.from("pl_contest_plans").select("contest_id, decision"),
    supabase.from("pl_contest_types").select("round_type, included"),
  ]);
  const refused = [contests, plans, types].find((reply) => reply.error);
  if (refused?.error) return { ok: false, error: supabaseReason(refused.error, refused.status) };
  const contestData = contestRows.safeParse(contests.data);
  const planData = planRows.safeParse(plans.data);
  const typeData = typeRows.safeParse(types.data);
  if (!contestData.success || !planData.success || !typeData.success) {
    return { ok: false, error: "Supabase returned the contests in an unexpected shape." };
  }

  const decisions = new Map(planData.data.map((plan) => [plan.contest_id, plan.decision]));
  const typesOn = new Set(typeData.data.filter((type) => type.included).map((type) => type.round_type));
  return {
    ok: true,
    contests: contestData.data
      .map((row) =>
        plannerContest(
          {
            contestId: row.contest_id,
            name: row.name,
            startAt: Date.parse(row.start_at),
            durationS: row.duration_s,
            registered: row.registered,
          },
          decisions.get(row.contest_id) ?? "auto",
          typesOn,
        ),
      )
      .filter((contest) => contest.endAt > now),
    types: [...typeData.data]
      .sort((a, b) => ROUND_TYPES.indexOf(a.round_type) - ROUND_TYPES.indexOf(b.round_type))
      .map((type) => ({ roundType: type.round_type, included: type.included })),
  };
}
