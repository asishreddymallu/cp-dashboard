import type { PlannerContest } from "@/lib/planner/contests";

/** A Codeforces round in the Planner, starting at `startIso` (India time, no offset), for 2 hours. */
export function plannerRound(id: string, startIso: string, fields: Partial<PlannerContest> = {}): PlannerContest {
  const startAt = Date.parse(`${startIso}+05:30`);
  return {
    contestId: id,
    name: `Codeforces Round ${id} (Div. 2)`,
    startAt,
    durationS: 7200,
    endAt: startAt + 7_200_000,
    registered: null,
    roundType: "div2",
    decision: "auto",
    decidedAt: null,
    inPlanner: true,
    reason: "Div. 2 rounds are in by default",
    ...fields,
  };
}
