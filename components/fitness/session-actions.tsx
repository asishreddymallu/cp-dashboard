"use client";

import { useEffect, useRef } from "react";
import { ChangeError } from "@/components/ui/change-error";
import { SECONDARY_BUTTON, SMALL_BUTTON } from "@/components/ui/controls";
import { useChange, type ChangeAction } from "@/components/ui/use-change";
import type { SessionStatus } from "@/lib/fitness/model";

export interface SessionActionsProps {
  day: string;
  workoutId: string;
  workoutName: string;
  /** The day's session of this workout, or null when nothing's logged yet. */
  session: { id: string; status: SessionStatus; sets: number } | null;
  /** The week plans it for this day: nothing logged, it can be skipped. */
  planned: boolean;
  actions: { finish: ChangeAction; reopen: ChangeAction; skip: ChangeAction; discard: ChangeAction };
}

/**
 * A workout's buttons under its exercises: Finish once a set is logged,
 * Skip today before any is (or Remove, for one started by hand), Reopen
 * once done, and Undo after a skip (it takes focus, as the Planner's Undo does).
 */
export function SessionActions({ day, workoutId, workoutName, session, planned, actions }: SessionActionsProps) {
  const change = useChange();
  const undo = useRef<HTMLButtonElement>(null);
  const skipped = session?.status === "skipped";

  useEffect(() => {
    if (skipped) undo.current?.focus({ preventScroll: true });
  }, [skipped]);

  const busy = change.pending || undefined;
  return (
    <div className="flex flex-col gap-2 border-t border-border-subtle px-5 py-4">
      <div className="flex flex-wrap items-center gap-3">
        {session === null ? (
          planned ? (
            <button type="button" aria-disabled={busy} onClick={() => change.run(actions.skip, { day, workoutId })} className={SMALL_BUTTON}>
              Skip today
            </button>
          ) : null
        ) : session.status === "open" ? (
          session.sets > 0 ? (
            <button
              id={`finish-${workoutId}`}
              type="button"
              aria-disabled={busy}
              onClick={() => change.run(actions.finish, { id: session.id })}
              className={SECONDARY_BUTTON}
            >
              Finish workout
            </button>
          ) : (
            <button
              type="button"
              aria-disabled={busy}
              onClick={() => change.run(planned ? actions.skip : actions.discard, planned ? { day, workoutId } : { id: session.id })}
              className={SMALL_BUTTON}
            >
              {planned ? "Skip today" : `Remove ${workoutName}`}
            </button>
          )
        ) : session.status === "done" ? (
          <button type="button" aria-disabled={busy} onClick={() => change.run(actions.reopen, { id: session.id })} className={SMALL_BUTTON}>
            Reopen
          </button>
        ) : (
          <p aria-live="polite" className="flex items-center gap-2 text-text-soft">
            Skipped.
            <button
              ref={undo}
              type="button"
              aria-disabled={busy}
              onClick={() => change.run(actions.discard, { id: session.id })}
              className="-my-1 rounded-control px-2 py-1 font-medium text-text hover:bg-surface-active"
            >
              Undo
            </button>
          </p>
        )}
      </div>
      <ChangeError error={change.error} />
    </div>
  );
}
