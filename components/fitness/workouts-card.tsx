"use client";

import { useState } from "react";
import { Card } from "@/components/ui/card";
import { ChangeError } from "@/components/ui/change-error";
import { SMALL_BUTTON } from "@/components/ui/controls";
import { useChange, type ChangeAction } from "@/components/ui/use-change";
import { formatTarget, weekdayList } from "@/lib/fitness/format";
import { active, type Split, type Workout, type WorkoutExercise } from "@/lib/fitness/model";
import { ConfirmDelete } from "./confirm-delete";
import { NameForm } from "./name-form";
import { EXERCISE_LIST_ID, WorkoutExerciseForm } from "./workout-exercise-form";

export interface WorkoutsCardActions {
  saveWorkout: ChangeAction;
  setWorkoutArchived: ChangeAction;
  deleteWorkout: ChangeAction;
  saveWorkoutExercise: ChangeAction;
  moveWorkoutExercise: ChangeAction;
  removeWorkoutExercise: ChangeAction;
}

/** The workouts of the split, each with its exercises and their targets, edited in place. */
export function WorkoutsCard({ split, actions }: { split: Split; actions: WorkoutsCardActions }) {
  const workouts = active(split.workouts);
  const archived = split.workouts.filter((workout) => workout.archivedAt !== null);
  const names = new Map(split.exercises.map((exercise) => [exercise.id, exercise.name]));

  return (
    <Card title="Workouts" meta={workouts.length === 1 ? "1 workout" : `${workouts.length} workouts`}>
      <datalist id={EXERCISE_LIST_ID}>
        {active(split.exercises).map((exercise) => (
          <option key={exercise.id} value={exercise.name} />
        ))}
      </datalist>
      {workouts.length === 0 ? (
        <div className="flex flex-col gap-3 px-5 py-4">
          <p className="text-text-soft">No workouts yet. Name your first, like Push, then give it exercises.</p>
          <NameForm label="Workout name" placeholder="Push" submitLabel="Add workout" primary save={actions.saveWorkout} input={(name) => ({ id: null, name })} />
        </div>
      ) : (
        <>
          <ul className="divide-y divide-border-subtle">
            {workouts.map((workout) => (
              <WorkoutSection
                key={workout.id}
                workout={workout}
                weekdays={split.days.filter((day) => day.workoutId === workout.id).map((day) => day.weekday)}
                targets={split.workoutExercises.filter((target) => target.workoutId === workout.id).sort((a, b) => a.position - b.position)}
                names={names}
                actions={actions}
              />
            ))}
          </ul>
          <div className="border-t border-border-subtle px-5 py-4">
            <NameForm label="New workout's name" placeholder="Pull" submitLabel="Add workout" save={actions.saveWorkout} input={(name) => ({ id: null, name })} />
          </div>
        </>
      )}
      {archived.length > 0 ? <ArchivedWorkouts workouts={archived} restore={actions.setWorkoutArchived} /> : null}
    </Card>
  );
}

interface WorkoutSectionProps {
  workout: Workout;
  weekdays: number[];
  targets: WorkoutExercise[];
  names: Map<string, string>;
  actions: WorkoutsCardActions;
}

function WorkoutSection({ workout, weekdays, targets, names, actions }: WorkoutSectionProps) {
  const [renaming, setRenaming] = useState(false);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const archive = useChange();

  return (
    <li className="flex flex-col gap-3 px-5 py-4">
      {renaming ? (
        <NameForm
          label={`New name for ${workout.name}`}
          initial={workout.name}
          submitLabel="Save"
          save={actions.saveWorkout}
          input={(name) => ({ id: workout.id, name })}
          onDone={() => setRenaming(false)}
          onCancel={() => setRenaming(false)}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="min-w-0 flex-1">
            <h3 className="font-semibold">{workout.name}</h3>
            <p className="text-xs text-text-muted">{weekdays.length > 0 ? `On ${weekdayList(weekdays)}` : "Not on the week"}</p>
          </div>
          <button type="button" onClick={() => setRenaming(true)} aria-label={`Rename ${workout.name}`} className={SMALL_BUTTON}>
            Rename
          </button>
          <button
            type="button"
            aria-disabled={archive.pending || undefined}
            onClick={() => archive.run(actions.setWorkoutArchived, { id: workout.id, archived: true })}
            aria-label={`Archive ${workout.name}`}
            className={SMALL_BUTTON}
          >
            Archive
          </button>
          <ConfirmDelete name={workout.name} remove={actions.deleteWorkout} id={workout.id} />
          <ChangeError error={archive.error} className="basis-full" />
        </div>
      )}

      {targets.length > 0 ? (
        <ol className="flex flex-col divide-y divide-border-subtle rounded-control border border-border-subtle">
          {targets.map((target, index) =>
            editing === target.id ? (
              <li key={target.id} className="p-3">
                <WorkoutExerciseForm
                  workoutId={workout.id}
                  editing={{ target, name: names.get(target.exerciseId) ?? "" }}
                  save={actions.saveWorkoutExercise}
                  onClose={() => setEditing(null)}
                />
              </li>
            ) : (
              <TargetRow
                key={target.id}
                target={target}
                name={names.get(target.exerciseId) ?? "Exercise"}
                first={index === 0}
                last={index === targets.length - 1}
                onEdit={() => setEditing(target.id)}
                actions={actions}
              />
            ),
          )}
        </ol>
      ) : (
        <p className="text-text-muted">No exercises yet.</p>
      )}

      {editing === "new" ? (
        <WorkoutExerciseForm workoutId={workout.id} editing={null} save={actions.saveWorkoutExercise} onClose={() => setEditing(null)} />
      ) : (
        <button type="button" onClick={() => setEditing("new")} className={`${SMALL_BUTTON} self-start`}>
          Add exercise to {workout.name}
        </button>
      )}
    </li>
  );
}

interface TargetRowProps {
  target: WorkoutExercise;
  name: string;
  first: boolean;
  last: boolean;
  onEdit: () => void;
  actions: WorkoutsCardActions;
}

function TargetRow({ target, name, first, last, onEdit, actions }: TargetRowProps) {
  const change = useChange();
  const busy = change.pending || undefined;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
      <div className="min-w-0 flex-1 basis-48">
        <p className="font-medium">{name}</p>
        <p className="text-xs text-text-muted">{formatTarget(target)}</p>
      </div>
      <span className="flex flex-wrap gap-2">
        <button type="button" onClick={onEdit} aria-label={`Edit ${name}`} className={SMALL_BUTTON}>
          Edit
        </button>
        {first ? null : (
          <button type="button" aria-disabled={busy} onClick={() => change.run(actions.moveWorkoutExercise, { id: target.id, direction: "up" })} aria-label={`Move ${name} up`} className={SMALL_BUTTON}>
            Up
          </button>
        )}
        {last ? null : (
          <button type="button" aria-disabled={busy} onClick={() => change.run(actions.moveWorkoutExercise, { id: target.id, direction: "down" })} aria-label={`Move ${name} down`} className={SMALL_BUTTON}>
            Down
          </button>
        )}
        <button type="button" aria-disabled={busy} onClick={() => change.run(actions.removeWorkoutExercise, { id: target.id })} aria-label={`Remove ${name} from the workout`} className={SMALL_BUTTON}>
          Remove
        </button>
      </span>
      <ChangeError error={change.error} className="basis-full" />
    </li>
  );
}

function ArchivedWorkouts({ workouts, restore }: { workouts: Workout[]; restore: ChangeAction }) {
  return (
    <details className="border-t border-border-subtle px-5 py-3">
      <summary className="cursor-pointer text-text-soft">Archived ({workouts.length})</summary>
      <ul className="mt-2 flex flex-col gap-2">
        {workouts.map((workout) => (
          <RestoreRow key={workout.id} name={workout.name} id={workout.id} restore={restore} />
        ))}
      </ul>
    </details>
  );
}

/** An archived workout or exercise, muted, with Restore. */
export function RestoreRow({ name, id, restore }: { name: string; id: string; restore: ChangeAction }) {
  const change = useChange();
  return (
    <li className="flex flex-wrap items-center gap-3">
      <span className="min-w-0 flex-1 text-text-muted">{name}</span>
      <button type="button" aria-disabled={change.pending || undefined} onClick={() => change.run(restore, { id, archived: false })} aria-label={`Restore ${name}`} className={SMALL_BUTTON}>
        Restore
      </button>
      <ChangeError error={change.error} className="basis-full" />
    </li>
  );
}
