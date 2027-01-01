"use client";

import { useId, useState, type FormEvent } from "react";
import { ChangeError } from "@/components/ui/change-error";
import { CONTROL, SMALL_BUTTON } from "@/components/ui/controls";
import { useChange, type ChangeAction } from "@/components/ui/use-change";

interface OtherWorkoutProps {
  day: string;
  /** The active workouts not on the page yet. */
  workouts: readonly { id: string; name: string }[];
  /** "Do another workout", or "Train anyway" on a rest day. */
  label: string;
  start: ChangeAction;
}

/** A workout that isn't the week's for the day: pick it and Start. */
export function OtherWorkout({ day, workouts, label, start }: OtherWorkoutProps) {
  const [choice, setChoice] = useState(workouts[0]?.id ?? "");
  const change = useChange();
  const selectId = useId();
  if (workouts.length === 0) return null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (choice !== "") change.run(start, { day, workoutId: choice });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor={selectId} className="text-text-soft">
          {label}
        </label>
        <span className="w-44">
          <select id={selectId} value={choice} onChange={(event) => setChoice(event.target.value)} className={CONTROL}>
            {workouts.map((workout) => (
              <option key={workout.id} value={workout.id}>
                {workout.name}
              </option>
            ))}
          </select>
        </span>
        <button type="submit" aria-disabled={change.pending || undefined} className={SMALL_BUTTON}>
          Start
        </button>
      </div>
      <ChangeError error={change.error} />
    </form>
  );
}
