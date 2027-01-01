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
const planRows = z.array(z.object({ contest_id: z.string(), decision: z.enum(["include", "skip"]), decided_at: z.string() }));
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
      .select(CONTEST_COLUMNS)
      .eq("platform", CF_PLATFORM)
      .gte("start_at", new Date(now - BEHIND_MS).toISOString())
      .order("start_at", { ascending: true })
      .limit(CONTEST_LIMIT),
    supabase.from("pl_contest_plans").select(PLAN_COLUMNS),
    supabase.from("pl_contest_types").select(TYPE_COLUMNS),
  ]);
  const refused = [contests, plans, types].find((reply) => reply.error);
  if (refused?.error) return { ok: false, error: supabaseReason(refused.error, refused.status) };
  const built = buildPlannerContests(contests.data, plans.data, types.data);
  return built.ok ? { ...built, contests: built.contests.filter((contest) => contest.endAt > now) } : built;
}

/** The columns buildPlannerContests reads from each table. */
export const CONTEST_COLUMNS = "contest_id, name, start_at, duration_s, registered";
export const PLAN_COLUMNS = "contest_id, decision, decided_at";
export const TYPE_COLUMNS = "round_type, included";

/**
 * Rounds from cp_contests rows, with your word on each (pl_contest_plans)
 * and the types switched on (pl_contest_types): each with whether it's in
 * the Planner and why, soonest first. For the pages and for the calendar sync.
 */
export function buildPlannerContests(contestRowsData: unknown, planRowsData: unknown, typeRowsData: unknown): PlannerContestsLoad {
  const contestData = contestRows.safeParse(contestRowsData);
  const planData = planRows.safeParse(planRowsData);
  const typeData = typeRows.safeParse(typeRowsData);
  if (!contestData.success || !planData.success || !typeData.success) {
    return { ok: false, error: "Supabase returned the contests in an unexpected shape." };
  }
  const plans = new Map(planData.data.map((plan) => [plan.contest_id, plan]));
  const typesOn = new Set(typeData.data.filter((type) => type.included).map((type) => type.round_type));
  return {
    ok: true,
    contests: contestData.data
      .map((row) => {
        const plan = plans.get(row.contest_id);
        return plannerContest(
          { contestId: row.contest_id, name: row.name, startAt: Date.parse(row.start_at), durationS: row.duration_s, registered: row.registered },
          plan?.decision ?? "auto",
          typesOn,
          plan ? Date.parse(plan.decided_at) : null,
        );
      })
      .sort((a, b) => a.startAt - b.startAt),
    types: [...typeData.data]
      .sort((a, b) => ROUND_TYPES.indexOf(a.round_type) - ROUND_TYPES.indexOf(b.round_type))
      .map((type) => ({ roundType: type.round_type, included: type.included })),
  };
}
