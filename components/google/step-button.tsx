"use client";

import { useId, useState, useTransition } from "react";
import { OFF_BUTTON, PRIMARY_BUTTON, SMALL_BUTTON, SMALL_OFF_BUTTON } from "@/components/planner/ui";
import type { GoogleStep } from "@/lib/google/steps";

interface StepButtonProps {
  step: GoogleStep;
  label: string;
  /** The page's one accent button: Connect Google, before connecting. */
  primary: boolean;
  /** Google isn't set up here: the button does nothing. */
  off: boolean;
  /** Why the step waits, shown under the button: "Connect first". */
  waitingFor: string | null;
  connect: (step: GoogleStep) => Promise<{ error: string }>;
}

/** Asks Google for one step of the trial: the action sends you to Google, or says why it can't. */
export function StepButton({ step, label, primary, off, waitingFor, connect }: StepButtonProps) {
  const noteId = useId();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const disabled = off || waitingFor !== null;

  const press = () => {
    if (disabled || pending) return;
    setError(null);
    startTransition(async () => {
      // On success the action redirects to Google, and nothing comes back here.
      const result = await connect(step);
      setError(result.error);
    });
  };

  return (
    <div className="flex flex-col items-end gap-1.5">
      <button
        type="button"
        onClick={press}
        aria-disabled={disabled || pending || undefined}
        aria-describedby={waitingFor ? noteId : undefined}
        // Off (Google not set up here, or waiting for Connect) looks off; busy keeps its look.
        className={disabled ? (primary ? OFF_BUTTON : SMALL_OFF_BUTTON) : primary ? PRIMARY_BUTTON : SMALL_BUTTON}
      >
        {pending ? "Opening Google…" : label}
      </button>
      {waitingFor ? (
        <p id={noteId} className="text-xs text-text-muted">
          {waitingFor}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="max-w-xs text-right text-pretty text-bad">
          {error}
        </p>
      ) : null}
    </div>
  );
}
