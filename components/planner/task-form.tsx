"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type FormEvent } from "react";
import { CrossIcon } from "@/components/ui/icons";
import type { PlannerChange } from "@/lib/planner/change";
import type { Course, Task } from "@/lib/planner/model";
import { EMPTY_TASK_VALUES, missingIn, taskInputFrom, valuesFromTask } from "@/lib/planner/task-form";
import { TaskFields } from "./task-fields";
import { PRIMARY_BUTTON, SECONDARY_BUTTON, SMALL_BUTTON } from "./ui";

interface TaskFormProps {
  /** The task to edit, or null to add one by hand. */
  task: Task | null;
  courses: readonly Course[];
  /** Where Save and Cancel go back to: the Tasks page with its filters. */
  backHref: string;
  save: (input: unknown) => Promise<PlannerChange>;
  remove: (input: unknown) => Promise<PlannerChange>;
}

/** Every field of a task, for editing one or adding one by hand; Delete keeps it for Undo. */
export function TaskForm({ task, courses, backHref, save, remove }: TaskFormProps) {
  const router = useRouter();
  const idPrefix = useId();
  const [values, setValues] = useState(() => (task ? valuesFromTask(task) : EMPTY_TASK_VALUES));
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const run = (change: () => Promise<PlannerChange>, then: string) => {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      const result = await change();
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.push(then);
      router.refresh();
    });
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const made = taskInputFrom(values, task?.id ?? null, task?.source ?? "manual");
    if (!made.ok) {
      setError(made.error);
      return;
    }
    run(() => save(made.input), backHref);
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 px-5 py-4">
      <TaskFields
        idPrefix={idPrefix}
        values={values}
        onChange={(patch) => setValues((current) => ({ ...current, ...patch }))}
        courses={courses}
        missing={missingIn(values)}
        showStatus
        showNotes
        showExam
      />
      {error ? (
        <p role="alert" className="flex items-start gap-2 text-bad">
          <CrossIcon className="mt-0.75 shrink-0" />
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" aria-disabled={pending || undefined} className={PRIMARY_BUTTON}>
          {pending ? "Saving…" : task ? "Save changes" : "Add task"}
        </button>
        <Link href={backHref} className={SECONDARY_BUTTON}>
          Cancel
        </Link>
        {task ? (
          <button
            type="button"
            aria-disabled={pending || undefined}
            onClick={() => run(() => remove({ id: task.id }), `/tasks?deleted=${task.id}`)}
            className={`${SMALL_BUTTON} ml-auto text-bad`}
          >
            Delete
          </button>
        ) : null}
      </div>
    </form>
  );
}
