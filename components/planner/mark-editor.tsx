"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type FormEvent } from "react";
import { CrossIcon } from "@/components/ui/icons";
import type { PlannerChange } from "@/lib/planner/change";
import { markInputFrom, oneDecimal, type Mark, type MarkFormValues, type MarkRow } from "@/lib/planner/marks";
import { CONTROL, FIELD_LABEL, SMALL_BUTTON } from "./ui";

export type MarkAction = (input: unknown) => Promise<PlannerChange>;

interface MarkActions {
  save: MarkAction;
  remove: MarkAction;
}

/** "24.5 / 30 · weight 30% · counts 24.5%", or "Not marked yet · weight 30%". */
export function markLine(mark: Mark | null): string {
  if (!mark) return "Not marked yet";
  const weight = mark.weight === null ? "no weight yet" : `weight ${oneDecimal(mark.weight)}%`;
  if (mark.score === null) return `Not marked yet · out of ${oneDecimal(mark.maxScore)} · ${weight}`;
  const counts = mark.weight === null ? [] : [`counts ${oneDecimal((mark.score / mark.maxScore) * mark.weight)}%`];
  return [`${oneDecimal(mark.score)} / ${oneDecimal(mark.maxScore)}`, weight, ...counts].join(" · ");
}

const valuesOf = (courseId: string, row: MarkRow | null): MarkFormValues => ({
  id: row?.mark?.id ?? null,
  courseId,
  taskId: row?.taskId ?? null,
  title: row?.title ?? "",
  score: row?.mark?.score === null || row?.mark?.score === undefined ? "" : String(row.mark.score),
  maxScore: row?.mark ? String(row.mark.maxScore) : "",
  weight: row?.mark?.weight === null || row?.mark?.weight === undefined ? "" : String(row.mark.weight),
});

/** One row of a course's marks: the mark in words, and Edit (or Add mark for a quiz or exam not marked yet), which opens its form in place. */
export function MarkRowView({ row, courseId, save, remove }: { row: MarkRow; courseId: string } & MarkActions) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <li className="px-5 py-3.5">
        <MarkForm initial={valuesOf(courseId, row)} save={save} remove={row.mark ? remove : null} close={() => setEditing(false)} />
      </li>
    );
  }
  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-1 px-5 py-3.5">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{row.title}</p>
        <p className={`text-xs ${row.mark?.score != null ? "text-text-soft" : "text-text-muted"}`}>{markLine(row.mark)}</p>
      </div>
      <button type="button" onClick={() => setEditing(true)} aria-label={`${row.mark ? "Edit the mark for" : "Add a mark for"} ${row.title}`} className={SMALL_BUTTON}>
        {row.mark ? "Edit" : "Add mark"}
      </button>
    </li>
  );
}

/** Add a mark that isn't one of the course's quizzes or exams: an assignment, attendance, a lab. */
export function NewMark({ courseId, courseName, save }: { courseId: string; courseName: string; save: MarkAction }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-t border-border-subtle px-5 py-3">
      {open ? (
        <MarkForm initial={valuesOf(courseId, null)} save={save} remove={null} close={() => setOpen(false)} />
      ) : (
        <button type="button" onClick={() => setOpen(true)} aria-label={`Add a mark in ${courseName}`} className={SMALL_BUTTON}>
          Add a mark
        </button>
      )}
    </div>
  );
}

interface MarkFormProps {
  initial: MarkFormValues;
  save: MarkAction;
  remove: MarkAction | null;
  close: () => void;
}

function MarkForm({ initial, save, remove, close }: MarkFormProps) {
  const router = useRouter();
  const id = useId();
  const [values, setValues] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const run = (change: () => Promise<PlannerChange>) =>
    startTransition(async () => {
      const result = await change();
      if (!result.ok) {
        setError(result.error);
        return;
      }
      close();
      router.refresh();
    });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    const made = markInputFrom(values);
    if (!made.ok) {
      setError(made.error);
      return;
    }
    setError(null);
    run(() => save(made.input));
  };
  const field = (name: "title" | "score" | "maxScore" | "weight", label: string, hint?: string) => (
    <div className={`flex min-w-0 flex-col gap-1.5 ${name === "title" ? "sm:col-span-2" : ""}`}>
      <label htmlFor={`${id}-${name}`} className={FIELD_LABEL}>
        {label}
      </label>
      <input
        id={`${id}-${name}`}
        value={values[name]}
        inputMode={name === "title" ? undefined : "decimal"}
        autoComplete="off"
        maxLength={name === "title" ? 120 : 16}
        aria-describedby={hint ? `${id}-${name}-note` : undefined}
        onChange={(event) => setValues((current) => ({ ...current, [name]: event.target.value }))}
        className={CONTROL}
      />
      {hint ? (
        <p id={`${id}-${name}-note`} className="text-xs text-text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-5">
        {field("title", "Title")}
        {field("score", "Score", "Empty until it's marked; 24.5/30 works")}
        {field("maxScore", "Out of")}
        {field("weight", "Weight %", "Its share of the course")}
      </div>
      {error ? (
        <p role="alert" className="flex items-start gap-2 text-bad">
          <CrossIcon className="mt-0.75 shrink-0" />
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" aria-disabled={pending || undefined} className={SMALL_BUTTON}>
          {pending ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={close} className={SMALL_BUTTON}>
          Cancel
        </button>
        {remove && initial.id ? (
          <button
            type="button"
            aria-disabled={pending || undefined}
            onClick={() => !pending && run(() => remove({ id: initial.id }))}
            className={`${SMALL_BUTTON} ml-auto text-bad`}
          >
            Delete
          </button>
        ) : null}
      </div>
    </form>
  );
}
