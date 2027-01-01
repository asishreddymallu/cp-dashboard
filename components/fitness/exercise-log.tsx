"use client";

import { useId, useState, type FormEvent } from "react";
import { ChangeError } from "@/components/ui/change-error";
import { CONTROL, ICON_BUTTON, PRIMARY_BUTTON, SMALL_BUTTON } from "@/components/ui/controls";
import { CheckIcon, CrossIcon } from "@/components/ui/icons";
import { useChange, type ChangeAction } from "@/components/ui/use-change";
import { formatShortDay } from "@/lib/date";
import { formatKg, formatSet, formatSetShort, formatTarget } from "@/lib/fitness/format";
import { parseKg, parseSetReps } from "@/lib/fitness/forms";
import { DEFAULT_REST_SECONDS, MAX_SET_NUMBER, type DatedSet, type LoggedSet } from "@/lib/fitness/model";
import { estimatedOneRepMax } from "@/lib/fitness/progress";
import type { PlannedExercise } from "@/lib/fitness/today";
import { prefill } from "@/lib/fitness/today";
import { useRestTimer } from "./rest-timer";

export interface ExerciseLogActions {
  logSet: ChangeAction;
  deleteSet: ChangeAction;
}

interface ExerciseLogProps {
  day: string;
  workoutId: string;
  /** Its workout's name, for the empty-target line of an exercise the workout dropped. */
  workoutName: string;
  exercise: PlannedExercise;
  lastTime: { day: string; sets: DatedSet[] } | null;
  /** The best estimate a new set has to beat to be a new best; null when there's nothing to beat. */
  bestBefore: number | null;
  /** This exercise's logged sets that were new bests. */
  newBestIds: readonly string[];
  /** The exercise the rest timer points to after this one's last set; null when this is the last. */
  nextExerciseName: string | null;
  /** This exercise holds the page's next set: its first Log is the accent button. */
  isNext: boolean;
  /** Sets can be logged and changed (a day in the window, and not skipped). */
  editable: boolean;
  actions: ExerciseLogActions;
}

/**
 * One exercise of a workout: its targets and last time, then a row per set,
 * logged ones as "60 kg × 10" and the rest as reps and kg inputs filled in
 * from last time. Logging a set starts the rest timer at once (today only).
 */
export function ExerciseLog(props: ExerciseLogProps) {
  const { exercise, lastTime, editable, isNext } = props;
  const [extra, setExtra] = useState(0);
  const targetSets = exercise.target?.targetSets ?? 0;
  // A workout that can't be logged (skipped) shows only what was logged, not empty rows.
  const rows = editable
    ? Math.min(Math.max(targetSets, exercise.sets.length + (targetSets === 0 ? 1 : 0)) + extra, MAX_SET_NUMBER)
    : exercise.sets.length;
  const lastNumber = exercise.sets.reduce((last, set) => Math.max(last, set.setNumber), 0);
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2 px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
        <h3 id={headingId} className="font-semibold">
          {exercise.name}
        </h3>
        <p className="text-xs text-text-muted">{exercise.target ? formatTarget(exercise.target) : `Not in ${props.workoutName} any more`}</p>
      </div>
      {lastTime ? (
        <p className="text-xs text-text-muted">
          Last time, {formatShortDay(lastTime.day)}: <span className="font-mono">{lastTime.sets.map(formatSetShort).join(" · ")}</span>
        </p>
      ) : null}
      <ol className="flex flex-col gap-1.5">
        {Array.from({ length: rows }, (_, index) => {
          const set = exercise.sets[index];
          return set ? (
            <LoggedRow key={set.id} {...props} set={set} index={index} />
          ) : (
            <NewRow
              key={`new-${index}`}
              {...props}
              index={index}
              setNumber={lastNumber + (index - exercise.sets.length) + 1}
              accent={isNext && index === exercise.sets.length}
              initial={prefill(index, exercise.target, lastTime)}
            />
          );
        })}
      </ol>
      {editable && rows < MAX_SET_NUMBER ? (
        <button
          type="button"
          onClick={() => setExtra((count) => count + 1)}
          className="self-start rounded-control px-2 py-1 text-xs font-medium text-text-soft hover:bg-surface-active"
        >
          Add a set
        </button>
      ) : null}
    </section>
  );
}

interface RowProps extends ExerciseLogProps {
  index: number;
}

/** What the rest timer says is next after set `index`, or null when the workout's done. */
function nextLabel({ exercise, nextExerciseName }: ExerciseLogProps, index: number): string | null {
  const targetSets = exercise.target?.targetSets ?? 0;
  if (index + 1 < targetSets) return `${exercise.name} · set ${index + 2} of ${targetSets}`;
  return nextExerciseName;
}

function NewRow(props: RowProps & { setNumber: number; accent: boolean; initial: { reps: string; kg: string } }) {
  const { index, setNumber, accent, initial, editable } = props;
  const [logged, setLogged] = useState<number | null>(null);
  return (
    <li>
      <SetForm
        {...props}
        setNumber={setNumber}
        initial={initial}
        submitLabel="Log"
        submitClass={accent ? `${PRIMARY_BUTTON} max-md:h-11` : `${SMALL_BUTTON} max-md:h-11`}
        disabled={!editable}
        onLogged={(e1rm) => setLogged(e1rm)}
        newBest={logged !== null && props.bestBefore !== null && logged > props.bestBefore}
        label={`Set ${index + 1}`}
      />
    </li>
  );
}

function LoggedRow(props: RowProps & { set: LoggedSet }) {
  const { set, index, exercise, editable, newBestIds } = props;
  const [editing, setEditing] = useState(false);
  const remove = useChange();
  const isBest = newBestIds.includes(set.id);

  if (editing) {
    return (
      <li>
        <SetForm
          {...props}
          setNumber={set.setNumber}
          initial={{ reps: String(set.reps), kg: set.weightKg === null ? "" : formatKg(set.weightKg) }}
          submitLabel="Save"
          submitClass={`${SMALL_BUTTON} max-md:h-11`}
          disabled={false}
          onLogged={() => setEditing(false)}
          onCancel={() => setEditing(false)}
          newBest={false}
          label={`Set ${index + 1}`}
          restarts={false}
        />
      </li>
    );
  }
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="flex w-16 items-center gap-1.5 text-xs text-text-muted">
        <CheckIcon className="shrink-0 text-ok" />
        Set {index + 1}
      </span>
      <span className="font-mono">{formatSet(set)}</span>
      {isBest ? <NewBestChip /> : null}
      {editable ? (
        <span className="ml-auto flex gap-2">
          <button type="button" onClick={() => setEditing(true)} aria-label={`Edit set ${index + 1} of ${exercise.name}`} className={SMALL_BUTTON}>
            Edit
          </button>
          <button
            type="button"
            onClick={() => remove.run(props.actions.deleteSet, { id: set.id })}
            aria-disabled={remove.pending || undefined}
            aria-label={`Delete set ${index + 1} of ${exercise.name}`}
            className={ICON_BUTTON}
          >
            <CrossIcon />
          </button>
        </span>
      ) : null}
      <ChangeError error={remove.error} className="basis-full text-sm" />
    </li>
  );
}

/** "New best", with its check drawn when it's just been set. */
function NewBestChip({ reveal = false }: { reveal?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-chip border border-ok-border px-2 py-0.5 text-xs font-semibold text-ok motion-safe:animate-chip-in">
      <CheckIcon className="shrink-0" reveal={reveal} />
      New best
    </span>
  );
}

interface SetFormProps extends RowProps {
  setNumber: number;
  initial: { reps: string; kg: string };
  submitLabel: string;
  submitClass: string;
  disabled: boolean;
  /** Called after the save, with the set's estimate (or null). */
  onLogged: (e1rm: number | null) => void;
  onCancel?: () => void;
  newBest: boolean;
  label: string;
  /** Logging starts the rest timer; saving an edit doesn't. */
  restarts?: boolean;
}

/** Reps and kg for a set, and its button. Enter in either field logs it. */
function SetForm(props: SetFormProps) {
  const { day, workoutId, exercise, setNumber, initial, index, actions, disabled, restarts = true } = props;
  const [reps, setReps] = useState(initial.reps);
  const [kg, setKg] = useState(initial.kg);
  const [problem, setProblem] = useState<string | null>(null);
  const change = useChange();
  const rest = useRestTimer();
  const repsId = useId();
  const kgId = useId();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (disabled || change.pending) return;
    const parsedReps = parseSetReps(reps);
    const parsedKg = parseKg(kg);
    if (!parsedReps.ok || !parsedKg.ok) {
      setProblem(!parsedReps.ok ? parsedReps.error : !parsedKg.ok ? parsedKg.error : null);
      return;
    }
    setProblem(null);
    const next = restarts ? nextLabel(props, index) : null;
    if (restarts && rest) {
      if (next !== null) rest.start(exercise.target?.restSeconds ?? DEFAULT_REST_SECONDS, next);
      else document.getElementById(`finish-${workoutId}`)?.focus();
    }
    change.run(
      actions.logSet,
      { day, workoutId, exerciseId: exercise.exerciseId, setNumber, reps: parsedReps.value, weightKg: parsedKg.value },
      () => props.onLogged(estimatedOneRepMax(parsedKg.value, parsedReps.value)),
    );
  };

  const error = problem ?? change.error;
  return (
    <form onSubmit={submit} aria-busy={change.pending || undefined} className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="w-16 text-xs text-text-muted">{props.label}</span>
      <label htmlFor={repsId} className="sr-only">
        Reps, {props.label.toLowerCase()} of {exercise.name}
      </label>
      <span className="w-18">
        <input
          id={repsId}
          value={reps}
          onChange={(event) => setReps(event.target.value)}
          inputMode="numeric"
          autoComplete="off"
          placeholder="reps"
          disabled={disabled}
          aria-invalid={problem !== null && !parseSetReps(reps).ok ? true : undefined}
          className={`${CONTROL} text-center font-mono max-md:h-11`}
        />
      </span>
      <span aria-hidden className="text-text-muted">
        ×
      </span>
      <label htmlFor={kgId} className="sr-only">
        Kilograms, {props.label.toLowerCase()} of {exercise.name}, blank for none
      </label>
      <span className="w-22">
        <input
          id={kgId}
          value={kg}
          onChange={(event) => setKg(event.target.value)}
          inputMode="decimal"
          autoComplete="off"
          placeholder="kg"
          disabled={disabled}
          aria-invalid={problem !== null && !parseKg(kg).ok ? true : undefined}
          className={`${CONTROL} text-center font-mono max-md:h-11`}
        />
      </span>
      <button type="submit" disabled={disabled} aria-disabled={change.pending || undefined} className={props.submitClass}>
        {change.pending ? "Saving…" : props.submitLabel}
      </button>
      {props.onCancel ? (
        <button type="button" onClick={props.onCancel} className="rounded-control px-2 py-1 text-xs font-medium text-text-soft hover:bg-surface-active">
          Cancel
        </button>
      ) : null}
      {props.newBest ? <NewBestChip reveal /> : null}
      <ChangeError error={error} className="basis-full text-sm" />
    </form>
  );
}
