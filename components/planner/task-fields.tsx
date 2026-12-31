"use client";

import type { ReactNode, Ref } from "react";
import { KIND_LABELS, STATUS_LABELS, TASK_KINDS, TASK_STATUSES, type Course, type TaskKind, type TaskStatus } from "@/lib/planner/model";
import type { Missing } from "@/lib/planner/quick-add";
import type { TaskFormValues } from "@/lib/planner/task-form";
import { CONTROL, FIELD_LABEL } from "./ui";

interface TaskFieldsProps {
  /** Unique per form, for the fields' ids. */
  idPrefix: string;
  values: TaskFormValues;
  onChange: (patch: Partial<TaskFormValues>) => void;
  /** The courses to offer: the active ones, and the task's own if it's archived. */
  courses: readonly Course[];
  /** What saving still needs: those fields say so. */
  missing: readonly Missing[];
  showStatus?: boolean;
  showNotes?: boolean;
  titleRef?: Ref<HTMLInputElement>;
}

/**
 * A task's fields, controlled: the edit form and quick add's preview both
 * use them. Day and time are India time; no time means the whole day.
 */
export function TaskFields({
  idPrefix,
  values,
  onChange,
  courses,
  missing,
  showStatus = false,
  showNotes = false,
  titleRef,
}: TaskFieldsProps) {
  const id = (name: string) => `${idPrefix}-${name}`;
  const needs = (field: Missing) => missing.includes(field);

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field id={id("title")} label="Title" need={needs("title") ? "Give it a title" : null} wide>
        <input
          ref={titleRef}
          id={id("title")}
          value={values.title}
          maxLength={200}
          aria-invalid={needs("title") || undefined}
          onChange={(event) => onChange({ title: event.target.value })}
          className={CONTROL}
        />
      </Field>
      <Field id={id("course")} label="Course" need={needs("course") ? "A deadline needs a course" : null}>
        <select
          id={id("course")}
          value={values.courseId}
          aria-invalid={needs("course") || undefined}
          onChange={(event) => onChange({ courseId: event.target.value })}
          className={CONTROL}
        >
          <option value="">No course</option>
          {courses.map((course) => (
            <option key={course.id} value={course.id}>
              {course.shortName} · {course.name}
            </option>
          ))}
        </select>
      </Field>
      <Field id={id("kind")} label="Kind">
        <select
          id={id("kind")}
          value={values.kind}
          onChange={(event) => onChange({ kind: event.target.value as TaskKind })}
          className={CONTROL}
        >
          {TASK_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {KIND_LABELS[kind]}
            </option>
          ))}
        </select>
      </Field>
      <Field id={id("day")} label="Due date" need={needs("due") ? "A deadline needs a due date" : null}>
        <input
          id={id("day")}
          type="date"
          value={values.day}
          aria-invalid={needs("due") || undefined}
          onChange={(event) => onChange({ day: event.target.value })}
          className={CONTROL}
        />
      </Field>
      <Field id={id("time")} label="Time" hint="Empty: due by the end of the day">
        <input
          id={id("time")}
          type="time"
          value={values.time}
          onChange={(event) => onChange({ time: event.target.value })}
          className={CONTROL}
        />
      </Field>
      <Field id={id("estimate")} label="Estimate" hint="Like 2h, 1h 30m or 45 min">
        <input
          id={id("estimate")}
          value={values.estimate}
          maxLength={20}
          autoComplete="off"
          onChange={(event) => onChange({ estimate: event.target.value })}
          className={CONTROL}
        />
      </Field>
      {showStatus ? (
        <Field id={id("status")} label="Status">
          <select
            id={id("status")}
            value={values.status}
            onChange={(event) => onChange({ status: event.target.value as TaskStatus })}
            className={CONTROL}
          >
            {TASK_STATUSES.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
      {showNotes ? (
        <Field id={id("notes")} label="Notes" wide>
          <textarea
            id={id("notes")}
            value={values.notes}
            maxLength={5000}
            rows={3}
            onChange={(event) => onChange({ notes: event.target.value })}
            className={`${CONTROL} h-auto py-2`}
          />
        </Field>
      ) : null}
    </div>
  );
}

interface FieldProps {
  id: string;
  label: string;
  hint?: string;
  /** What this field still needs, said under it in words. */
  need?: string | null;
  wide?: boolean;
  children: ReactNode;
}

function Field({ id, label, hint, need = null, wide = false, children }: FieldProps) {
  return (
    <div className={`flex min-w-0 flex-col gap-1.5 ${wide ? "sm:col-span-2" : ""}`}>
      <label htmlFor={id} className={FIELD_LABEL}>
        {label}
      </label>
      {children}
      {need ? <p className="text-xs text-warn">{need}</p> : hint ? <p className="text-xs text-text-muted">{hint}</p> : null}
    </div>
  );
}
