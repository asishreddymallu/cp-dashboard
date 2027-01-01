"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { ChangeError } from "@/components/ui/change-error";
import { CONTROL, FIELD_LABEL, SECONDARY_BUTTON } from "@/components/ui/controls";
import { useChange, type ChangeAction } from "@/components/ui/use-change";
import { formatKg, formatReps } from "@/lib/fitness/format";
import { parseKg, parseRest, parseTargetReps, parseTargetSets } from "@/lib/fitness/forms";
import type { WorkoutExercise } from "@/lib/fitness/model";

/** The datalist of your exercises' names, rendered once on the Split page. */
export const EXERCISE_LIST_ID = "fitness-exercise-names";

interface WorkoutExerciseFormProps {
  workoutId: string;
  /** The exercise in the workout being edited, with its name; null to add one. */
  editing: { target: WorkoutExercise; name: string } | null;
  save: ChangeAction;
  onClose: () => void;
}

/**
 * An exercise in a workout: its name (one of yours, in any case, or a new
 * one), sets, reps ("8" or "8–12"), an optional kg, and the rest after each set.
 */
export function WorkoutExerciseForm({ workoutId, editing, save, onClose }: WorkoutExerciseFormProps) {
  const target = editing?.target ?? null;
  const [name, setName] = useState(editing?.name ?? "");
  const [sets, setSets] = useState(target ? String(target.targetSets) : "3");
  const [reps, setReps] = useState(target ? formatReps(target.repsLow, target.repsHigh) : "8–12");
  const [kg, setKg] = useState(target?.targetWeightKg == null ? "" : formatKg(target.targetWeightKg));
  const [rest, setRest] = useState(target ? String(target.restSeconds) : "");
  const [problem, setProblem] = useState<string | null>(null);
  const change = useChange();
  const ids = { name: useId(), sets: useId(), reps: useId(), kg: useId(), rest: useId() };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = { sets: parseTargetSets(sets), reps: parseTargetReps(reps), kg: parseKg(kg), rest: parseRest(rest) };
    const failed = Object.values(parsed).find((each) => !each.ok);
    if (failed && !failed.ok) {
      setProblem(failed.error);
      return;
    }
    if (!parsed.sets.ok || !parsed.reps.ok || !parsed.kg.ok || !parsed.rest.ok) return;
    setProblem(null);
    change.run(
      save,
      {
        id: target?.id ?? null,
        workoutId,
        exerciseName: name,
        targetSets: parsed.sets.value,
        repsLow: parsed.reps.value.low,
        repsHigh: parsed.reps.value.high,
        targetWeightKg: parsed.kg.value,
        restSeconds: parsed.rest.value,
      },
      onClose,
    );
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-control border border-border-strong p-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[2fr_1fr_1fr_1fr_1fr]">
        <Field id={ids.name} label="Exercise" className="col-span-2 sm:col-span-1">
          <input id={ids.name} value={name} onChange={(event) => setName(event.target.value)} list={EXERCISE_LIST_ID} autoComplete="off" placeholder="Bench press" className={CONTROL} />
        </Field>
        <Field id={ids.sets} label="Sets">
          <input id={ids.sets} value={sets} onChange={(event) => setSets(event.target.value)} inputMode="numeric" className={`${CONTROL} font-mono`} />
        </Field>
        <Field id={ids.reps} label="Reps">
          <input id={ids.reps} value={reps} onChange={(event) => setReps(event.target.value)} placeholder="8 or 8–12" className={`${CONTROL} font-mono`} />
        </Field>
        <Field id={ids.kg} label="kg (optional)">
          <input id={ids.kg} value={kg} onChange={(event) => setKg(event.target.value)} inputMode="decimal" className={`${CONTROL} font-mono`} />
        </Field>
        <Field id={ids.rest} label="Rest (s or m:ss)">
          <input id={ids.rest} value={rest} onChange={(event) => setRest(event.target.value)} placeholder="90" className={`${CONTROL} font-mono`} />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" aria-disabled={change.pending || undefined} className={SECONDARY_BUTTON}>
          {target ? "Save" : "Add exercise"}
        </button>
        <button type="button" onClick={onClose} className="rounded-control px-2 py-1 font-medium text-text-soft hover:bg-surface-active">
          Cancel
        </button>
      </div>
      <ChangeError error={problem ?? change.error} />
    </form>
  );
}

function Field({ id, label, className = "", children }: { id: string; label: string; className?: string; children: ReactNode }) {
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className={FIELD_LABEL}>
        {label}
      </label>
      {children}
    </div>
  );
}
