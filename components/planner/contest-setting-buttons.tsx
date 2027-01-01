"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CheckIcon } from "@/components/ui/icons";
import type { PlannerChange } from "@/lib/planner/change";
import type { ContestDecision, PlannerContest } from "@/lib/planner/contests";
import { ROUND_LABELS, type RoundType } from "@/lib/problems/filters";
import { SMALL_BUTTON } from "./ui";

export type ContestAction = (input: unknown) => Promise<PlannerChange>;

/** Runs a change, then refreshes the page; a refusal shows under the button. */
function useChange() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (change: () => Promise<PlannerChange>) => {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      const result = await change();
      if (result.ok) router.refresh();
      else setError(result.error);
    });
  };
  return { pending, error, run };
}

function Refusal({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className="text-pretty text-bad">
      {error}
    </p>
  ) : null;
}

/** One type of round, on or off: a pressed button with a check and the type's name. */
export function ContestTypeToggle({ roundType, included, setType }: { roundType: RoundType; included: boolean; setType: ContestAction }) {
  const { pending, error, run } = useChange();
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        aria-pressed={included}
        aria-disabled={pending || undefined}
        onClick={() => run(() => setType({ roundType, included: !included }))}
        className={`${SMALL_BUTTON} gap-1.5 ${included ? "border-accent-border bg-accent-bg text-text" : "text-text-soft"}`}
      >
        {included ? <CheckIcon className="shrink-0 text-accent" /> : null}
        {ROUND_LABELS[roundType]}
      </button>
      <Refusal error={error} />
    </div>
  );
}

/** A round's one choice: Skip or Include against what its type says, or give it back to its type. */
export function ContestDecisionButton({ contest, decide }: { contest: PlannerContest; decide: ContestAction }) {
  const { pending, error, run } = useChange();
  const next: ContestDecision = contest.decision !== "auto" ? "auto" : contest.inPlanner ? "skip" : "include";
  const label = next === "auto" ? "Let its type decide" : next === "skip" ? "Skip" : "Include";
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        aria-label={`${label}: ${contest.name}`}
        aria-disabled={pending || undefined}
        onClick={() => run(() => decide({ contestId: contest.contestId, decision: next }))}
        className={`${SMALL_BUTTON} self-start`}
      >
        {label}
      </button>
      <Refusal error={error} />
    </div>
  );
}
