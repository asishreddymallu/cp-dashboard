"use client";

import { useState } from "react";
import { Card } from "@/components/ui/card";
import { ChangeError } from "@/components/ui/change-error";
import { SMALL_BUTTON } from "@/components/ui/controls";
import { useChange, type ChangeAction } from "@/components/ui/use-change";
import { active, type Exercise } from "@/lib/fitness/model";
import { ConfirmDelete } from "@/components/ui/confirm-delete";
import { NameForm } from "@/components/ui/name-form";
import { RestoreRow } from "@/components/ui/restore-row";

export interface ExercisesCardActions {
  saveExercise: ChangeAction;
  setExerciseArchived: ChangeAction;
  deleteExercise: ChangeAction;
}

/**
 * Your exercises: each lift once, whatever workouts it's in. Rename or
 * archive one (its history stays); delete one never logged and in no workout.
 */
export function ExercisesCard({ exercises, actions }: { exercises: readonly Exercise[]; actions: ExercisesCardActions }) {
  const current = active(exercises);
  const archived = exercises.filter((exercise) => exercise.archivedAt !== null);
  if (exercises.length === 0) return null;
  return (
    <Card title="Exercises" meta="Added from the workouts above">
      {current.length > 0 ? (
        <ul className="divide-y divide-border-subtle">
          {current.map((exercise) => (
            <ExerciseRow key={exercise.id} exercise={exercise} actions={actions} />
          ))}
        </ul>
      ) : (
        <p className="px-5 py-4 text-text-muted">Every exercise is archived.</p>
      )}
      {archived.length > 0 ? (
        <details className="border-t border-border-subtle px-5 py-3">
          <summary className="cursor-pointer text-text-soft">Archived ({archived.length})</summary>
          <ul className="mt-2 flex flex-col gap-2">
            {archived.map((exercise) => (
              <RestoreRow key={exercise.id} name={exercise.name} id={exercise.id} restore={actions.setExerciseArchived} />
            ))}
          </ul>
        </details>
      ) : null}
    </Card>
  );
}

function ExerciseRow({ exercise, actions }: { exercise: Exercise; actions: ExercisesCardActions }) {
  const [renaming, setRenaming] = useState(false);
  const archive = useChange();
  if (renaming) {
    return (
      <li className="px-5 py-3">
        <NameForm
          label={`New name for ${exercise.name}`}
          initial={exercise.name}
          submitLabel="Save"
          save={actions.saveExercise}
          input={(name) => ({ id: exercise.id, name })}
          onDone={() => setRenaming(false)}
          onCancel={() => setRenaming(false)}
        />
      </li>
    );
  }
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3">
      <span className="min-w-0 flex-1 font-medium">{exercise.name}</span>
      <button type="button" onClick={() => setRenaming(true)} aria-label={`Rename ${exercise.name}`} className={SMALL_BUTTON}>
        Rename
      </button>
      <button
        type="button"
        aria-disabled={archive.pending || undefined}
        onClick={() => archive.run(actions.setExerciseArchived, { id: exercise.id, archived: true })}
        aria-label={`Archive ${exercise.name}`}
        className={SMALL_BUTTON}
      >
        Archive
      </button>
      <ConfirmDelete name={exercise.name} remove={actions.deleteExercise} id={exercise.id} />
      <ChangeError error={archive.error} className="basis-full" />
    </li>
  );
}
