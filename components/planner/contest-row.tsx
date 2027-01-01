"use client";

import { useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { CheckIcon, CrossIcon } from "@/components/ui/icons";
import { registerUrl } from "@/lib/contests/format";
import type { PlannerChange } from "@/lib/planner/change";
import { contestTimeLine, type ContestDecision, type PlannerContest } from "@/lib/planner/contests";
import { SMALL_BUTTON } from "./ui";

/** How long a round just skipped stays, with Undo, before the list moves it. */
const UNDO_MS = 5000;

export type ContestDecisionAction = (input: unknown) => Promise<PlannerChange>;

interface ContestRowProps {
  contest: PlannerContest;
  now: number;
  decide: ContestDecisionAction;
}

/**
 * A Codeforces round among the tasks: a muted CF mark where a task's
 * checkbox sits (so the names share an edge), the round's name, when it
 * runs in India time and whether you're registered, and Skip. Skipped, it
 * stays a few seconds with Undo before the list refreshes.
 */
export function ContestRow({ contest, now, decide }: ContestRowProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [skipped, setSkipped] = useState(false);
  const undoButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!skipped) return;
    undoButton.current?.focus();
    const timer = setTimeout(() => router.refresh(), UNDO_MS);
    return () => clearTimeout(timer);
  }, [skipped, router]);

  const change = (decision: ContestDecision, after: () => void) => {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      const result = await decide({ contestId: contest.contestId, decision });
      if (result.ok) after();
      else setError(result.error);
    });
  };
  const skip = () => change("skip", () => setSkipped(true));
  // Undo puts back the word it had: its type's (auto), or your include. A skipped round isn't listed.
  const undo = () =>
    change(contest.decision, () => {
      setSkipped(false);
      router.refresh();
    });

  return (
    <li className="flex items-start gap-3 px-5 py-3">
      <span aria-hidden="true" className="-mx-1.5 -my-1 grid size-9 shrink-0 place-items-center font-mono text-xs text-text-muted">
        CF
      </span>
      <div className="min-w-0 flex-1">
        <p className={skipped ? "text-text-muted line-through" : "font-medium"}>{contest.name}</p>
        <p className="text-xs text-text-muted">{joined(contestMeta(contest, now))}</p>
        {skipped ? (
          <p aria-live="polite" className="mt-1.5 flex items-center gap-2 text-xs text-text-soft">
            Skipped.
            <button
              ref={undoButton}
              type="button"
              onClick={undo}
              className="-my-1 rounded-control px-2 py-1 font-medium text-text hover:bg-surface-active"
            >
              Undo
            </button>
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="mt-1.5 flex items-start gap-2 text-bad">
            <CrossIcon className="mt-0.75 shrink-0" />
            {error}
          </p>
        ) : null}
      </div>
      {skipped ? null : (
        <button
          type="button"
          aria-label={`Skip ${contest.name}`}
          aria-disabled={pending || undefined}
          onClick={skip}
          className={SMALL_BUTTON}
        >
          Skip
        </button>
      )}
    </li>
  );
}

/** "Codeforces contest", when it runs, and Registered (with a check) or a Register link before it starts. */
function contestMeta(contest: PlannerContest, now: number): ReactNode[] {
  const upcoming = contest.startAt > now;
  return [
    "Codeforces contest",
    contestTimeLine(contest, now),
    contest.registered === true ? (
      <span key="registered" className="inline-flex items-center gap-1 font-medium text-ok">
        <CheckIcon className="shrink-0" />
        Registered
      </span>
    ) : upcoming ? (
      <a
        key="register"
        href={registerUrl(contest.contestId)}
        target="_blank"
        rel="noreferrer"
        className="rounded-control font-medium text-text-soft underline underline-offset-2 hover:text-text"
      >
        Register
      </a>
    ) : null,
  ].filter((part) => part !== null);
}

function joined(parts: ReactNode[]): ReactNode {
  return parts.map((part, index) => (
    <Fragment key={index}>
      {index > 0 ? " · " : null}
      {part}
    </Fragment>
  ));
}
