import { z } from "zod";
import { ROUND_TYPES, type RoundType } from "@/lib/problems/filters";
import type { PlannerChange } from "./change";
import { CONTEST_DECISIONS } from "./contests";

/*
 * Your word on Codeforces rounds in the Planner: skip or include one round,
 * or switch a type of round on or off. Each checks the owner and validates
 * its input first; the writes use the secret key.
 */

export type Saved = { ok: true } | { ok: false; error: string };

export interface ContestPlanWrites {
  /** Null gives the round back to its type. */
  setDecision(contestId: string, decision: "include" | "skip" | null, at: string): Promise<Saved>;
  setTypeIncluded(roundType: RoundType, included: boolean): Promise<Saved>;
}

export interface ContestChangeDeps {
  isOwner: () => Promise<boolean>;
  writes: ContestPlanWrites;
  now: () => Date;
}

const SIGNED_OUT = "You're signed out. Sign in again to change your planner.";

const decisionInput = z.object({
  contestId: z.string().regex(/^\d{1,6}$/, { error: "That isn't a Codeforces round." }),
  decision: z.enum(CONTEST_DECISIONS, { error: "That isn't include or skip." }),
});
const typeInput = z.object({
  roundType: z.enum(ROUND_TYPES, { error: "That isn't a type of round." }),
  included: z.boolean({ error: "That isn't on or off." }),
});

/** Skip a round, include it whatever its type, or give it back to its type (auto). */
export async function setContestDecision(input: unknown, deps: ContestChangeDeps): Promise<PlannerChange> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = decisionInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { contestId, decision } = parsed.data;
  const saved = await deps.writes.setDecision(contestId, decision === "auto" ? null : decision, deps.now().toISOString());
  return settle(saved, contestId);
}

/** Switch a type of round on or off: its rounds join or leave the Planner unless you've said otherwise. */
export async function setContestType(input: unknown, deps: ContestChangeDeps): Promise<PlannerChange> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = typeInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  return settle(await deps.writes.setTypeIncluded(parsed.data.roundType, parsed.data.included), parsed.data.roundType);
}

function invalid(error: z.ZodError): PlannerChange {
  return { ok: false, error: error.issues[0]?.message ?? "That isn't something the planner can save." };
}

function settle(saved: Saved, id: string): PlannerChange {
  if (saved.ok) return { ok: true, id };
  console.error("[planner] contest write failed:", saved.error);
  return { ok: false, error: saved.error.startsWith("It isn't there") ? saved.error : `Couldn't save it: ${saved.error}` };
}
