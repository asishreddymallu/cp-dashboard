import { roundTypeOf } from "@/lib/contests/round-type";
import { contestEnd, formatStart } from "@/lib/contests/format";
import { istDay, WEEKDAYS, IST_OFFSET_MS } from "@/lib/date";
import { ROUND_LABELS, type RoundType } from "@/lib/problems/filters";
import { timeOfDay } from "./format";

/*
 * Codeforces rounds in the Planner (docs/PLANNER.md): read from Practice's
 * cp_contests, never copied. A round is in when you included it; out when you
 * skipped it; otherwise in when you're registered or its type is switched on.
 */

export const CONTEST_DECISIONS = ["auto", "include", "skip"] as const;
/** auto: its type (or your registration) decides; include or skip: you did. */
export type ContestDecision = (typeof CONTEST_DECISIONS)[number];

/** A round as cp_contests has it. */
export interface ContestFacts {
  contestId: string;
  name: string;
  /** Epoch ms. */
  startAt: number;
  durationS: number;
  /** What the userscript last saw on Codeforces' contests page; null before it has. */
  registered: boolean | null;
}

export interface PlannerContest extends ContestFacts {
  roundType: RoundType;
  /** Epoch ms. */
  endAt: number;
  decision: ContestDecision;
  /** When you last gave your word on it (include or skip); null when its type decides. */
  decidedAt: number | null;
  inPlanner: boolean;
  /** Why, in words: "Div. 2 rounds are in by default". */
  reason: string;
}

/** A round, with whether it's in the Planner and why. */
export function plannerContest(
  facts: ContestFacts,
  decision: ContestDecision,
  typesOn: ReadonlySet<RoundType>,
  decidedAt: number | null = null,
): PlannerContest {
  const roundType = roundTypeOf(facts.name);
  const base = { ...facts, roundType, endAt: contestEnd(facts), decision, decidedAt: decision === "auto" ? null : decidedAt };
  if (decision === "include") return { ...base, inPlanner: true, reason: "Included by you" };
  if (decision === "skip") return { ...base, inPlanner: false, reason: "Skipped by you" };
  if (facts.registered === true) return { ...base, inPlanner: true, reason: "You're registered" };
  const rounds = `${ROUND_LABELS[roundType]} rounds`;
  return typesOn.has(roundType)
    ? { ...base, inPlanner: true, reason: `${rounds} are in by default` }
    : { ...base, inPlanner: false, reason: `${rounds} aren't in by default` };
}

/**
 * When a round runs, in India time: "Sat 9 Jan, 20:05–22:05",
 * "Tomorrow, 20:05–22:05", "Running, ends 22:05", and the end's weekday when
 * it's on another day: "Sat 9 Jan, 23:35–02:05 (Sun)".
 */
export function contestTimeLine(contest: Pick<PlannerContest, "startAt" | "endAt">, now: number): string {
  const end = timeOfDay(contest.endAt);
  if (contest.startAt <= now) return `Running, ends ${end}`;
  const nextDay = istDay(contest.endAt) !== istDay(contest.startAt);
  const endDay = nextDay ? ` (${WEEKDAYS[new Date(contest.endAt + IST_OFFSET_MS).getUTCDay()]})` : "";
  return `${formatStart(contest.startAt, now)}–${end}${endDay}`;
}
