"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { CheckIcon, CrossIcon, WarnIcon } from "@/components/ui/icons";
import type { PlannerChange } from "@/lib/planner/change";
import { formatEstimate } from "@/lib/planner/estimate";
import { formatDue } from "@/lib/planner/format";
import { EXAM_PART_LABELS, KIND_LABELS, type Course, type Task, type TaskStatus } from "@/lib/planner/model";
import { isOverdue } from "@/lib/planner/sections";
import { CourseTag } from "./course-tag";
import { SMALL_BUTTON } from "./ui";

/** How long a task just ticked off stays, with Undo, before the list moves it. */
const UNDO_MS = 5000;

export type StatusAction = (input: unknown) => Promise<PlannerChange>;

interface TaskRowProps {
  task: Task;
  course: Course | null;
  now: number;
  editHref: string;
  setStatus: StatusAction;
}

/**
 * One task: a checkbox to tick it off, its course and title, then its kind,
 * due time, estimate and status. Ticked off, it stays a few seconds with
 * Undo before the list refreshes.
 */
export function TaskRow({ task, course, now, editHref, setStatus }: TaskRowProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  /**
   * Ticked off here: the status it had before, for Undo. Kept from the tick,
   * not read from props, which another row's refresh can change to done.
   */
  const [undoTo, setUndoTo] = useState<TaskStatus | null>(null);
  const justDone = undoTo !== null;
  const undoButton = useRef<HTMLButtonElement>(null);
  const done = task.status === "done" || justDone;

  useEffect(() => {
    if (!justDone) return;
    undoButton.current?.focus();
    const timer = setTimeout(() => router.refresh(), UNDO_MS);
    return () => clearTimeout(timer);
  }, [justDone, router]);

  const change = (status: TaskStatus) => {
    if (pending) return;
    const before = task.status;
    setError(null);
    startTransition(async () => {
      const result = await setStatus({ id: task.id, status });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (status === "done") {
        setUndoTo(before);
      } else {
        setUndoTo(null);
        router.refresh();
      }
    });
  };
  // Unticking: Undo puts back the status it had; a task that was done goes back to To do.
  const untick = () => change(undoTo ?? "todo");

  return (
    <li className="flex items-start gap-3 px-5 py-3">
      <label className="-mx-1.5 -my-1 grid size-9 shrink-0 cursor-pointer place-items-center rounded-control hover:bg-surface-active">
        <input
          type="checkbox"
          aria-label={`Done: ${task.title}`}
          checked={done}
          aria-disabled={pending || undefined}
          onChange={() => (done ? untick() : change("done"))}
          className="size-4 accent-accent"
        />
      </label>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2">
          {course ? <CourseTag course={course} /> : null}
          <span className={done ? "text-text-muted line-through" : "font-medium"}>{task.title}</span>
        </p>
        <p className="text-xs text-text-muted">{joined(taskMeta(task, now))}</p>
        {justDone ? (
          <p aria-live="polite" className="mt-1.5 flex items-center gap-2 text-xs text-text-soft">
            <CheckIcon className="shrink-0 text-ok" />
            Done.
            <button
              ref={undoButton}
              type="button"
              onClick={untick}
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
      <Link href={editHref} aria-label={`Edit ${task.title}`} className={SMALL_BUTTON}>
        Edit
      </Link>
    </li>
  );
}

/** Kind (or an exam's part), Overdue (in words, with an icon), due time, room, estimate, and Doing. */
function taskMeta(task: Task, now: number): ReactNode[] {
  return [
    task.examPart ? EXAM_PART_LABELS[task.examPart] : KIND_LABELS[task.kind],
    isOverdue(task, now) ? (
      <span key="overdue" className="inline-flex items-center gap-1 font-medium text-bad">
        <WarnIcon className="shrink-0" />
        Overdue
      </span>
    ) : null,
    task.dueAt === null ? null : formatDue(task.dueAt, task.dueAllDay, now),
    task.room,
    task.estimateMinutes === null ? null : formatEstimate(task.estimateMinutes),
    task.status === "doing" ? "Doing" : null,
    task.source === "classroom" ? "From Classroom" : null,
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
