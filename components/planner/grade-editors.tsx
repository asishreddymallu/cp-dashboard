"use client";

import { useRouter } from "next/navigation";
import { useDeferredValue, useId, useRef, useState, useTransition, type FormEvent } from "react";
import { CrossIcon, WarnIcon } from "@/components/ui/icons";
import type { PlannerChange } from "@/lib/planner/change";
import type { Grade, GradePoint, Semester } from "@/lib/planner/cgpa";
import { parseGradeLines } from "@/lib/planner/grade-paste";
import { CONTROL, FIELD_LABEL, SMALL_BUTTON } from "./ui";

export type GradeAction = (input: unknown) => Promise<PlannerChange>;

/** Runs a change, then closes the form and refreshes the page; a refusal shows under it. */
function useChange(after: () => void = () => {}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (change: () => Promise<PlannerChange>) => {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      const result = await change();
      if (!result.ok) {
        setError(result.error);
        return;
      }
      after();
      router.refresh();
    });
  };
  return { pending, error, setError, run };
}

function Refusal({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className="flex items-start gap-2 text-bad">
      <CrossIcon className="mt-0.75 shrink-0" />
      {error}
    </p>
  ) : null;
}

/** "3 credits", "1.5 credits", "1 credit". */
export function creditsLabel(credits: number): string {
  return `${credits} credit${credits === 1 ? "" : "s"}`;
}

/** One course's grade: code, name, credits and letter, edited in place. */
export function GradeRowView({ grade, scale, save, remove }: { grade: Grade; scale: readonly GradePoint[]; save: GradeAction; remove: GradeAction }) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <li className="px-5 py-3.5">
        <GradeForm semesterId={grade.semesterId} grade={grade} scale={scale} save={save} remove={remove} close={() => setEditing(false)} />
      </li>
    );
  }
  const counted = scale.find((each) => each.letter === grade.letter)?.points != null && !grade.additional;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3">
      <span className="w-20 shrink-0 font-mono text-text-muted">{grade.code}</span>
      <span className="min-w-0 flex-1">
        {grade.name}
        <span className="block text-xs text-text-muted">
          {creditsLabel(grade.credits)}
          {grade.additional ? " · Additional: not in the CGPA" : counted ? "" : " · Not counted"}
        </span>
      </span>
      <span className="w-8 font-semibold">{grade.letter}</span>
      <button type="button" onClick={() => setEditing(true)} aria-label={`Edit ${grade.code}`} className={SMALL_BUTTON}>
        Edit
      </button>
    </li>
  );
}

/** Add a course to a semester by hand. */
export function NewGrade({ semesterId, scale, save }: { semesterId: string; scale: readonly GradePoint[]; save: GradeAction }) {
  const [open, setOpen] = useState(false);
  return open ? (
    <div className="border-t border-border-subtle px-5 py-3.5">
      <GradeForm semesterId={semesterId} grade={null} scale={scale} save={save} remove={null} close={() => setOpen(false)} />
    </div>
  ) : (
    <button type="button" onClick={() => setOpen(true)} className={SMALL_BUTTON}>
      Add a course
    </button>
  );
}

interface GradeFormProps {
  semesterId: string;
  grade: Grade | null;
  scale: readonly GradePoint[];
  save: GradeAction;
  remove: GradeAction | null;
  close: () => void;
}

function GradeForm({ semesterId, grade, scale, save, remove, close }: GradeFormProps) {
  const id = useId();
  const [values, setValues] = useState({
    code: grade?.code ?? "",
    name: grade?.name ?? "",
    credits: grade ? String(grade.credits) : "",
    letter: grade?.letter ?? scale[0]?.letter ?? "A",
    additional: grade?.additional ?? false,
  });
  const { pending, error, setError, run } = useChange(close);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const credits = Number(values.credits.trim().replace(",", "."));
    if (!Number.isFinite(credits) || values.credits.trim() === "") {
      setError("Write the credits as a number, like 3 or 1.5.");
      return;
    }
    run(() => save({ id: grade?.id ?? null, semesterId, code: values.code, name: values.name, credits, letter: values.letter, additional: values.additional }));
  };
  const text = (name: "code" | "name" | "credits", label: string, max: number) => (
    <div className={`flex min-w-0 flex-col gap-1.5 ${name === "name" ? "sm:col-span-2" : ""}`}>
      <label htmlFor={`${id}-${name}`} className={FIELD_LABEL}>
        {label}
      </label>
      <input
        id={`${id}-${name}`}
        value={values[name]}
        maxLength={max}
        autoComplete="off"
        inputMode={name === "credits" ? "decimal" : undefined}
        onChange={(event) => setValues((current) => ({ ...current, [name]: event.target.value }))}
        className={CONTROL}
      />
    </div>
  );
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-5">
        {text("code", "Code", 14)}
        {text("name", "Name", 120)}
        {text("credits", "Credits", 5)}
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={`${id}-letter`} className={FIELD_LABEL}>
            Grade
          </label>
          <select id={`${id}-letter`} value={values.letter} onChange={(event) => setValues((current) => ({ ...current, letter: event.target.value }))} className={CONTROL}>
            {scale.map((each) => (
              <option key={each.letter} value={each.letter}>
                {each.letter}
              </option>
            ))}
          </select>
        </div>
      </div>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={values.additional}
          onChange={(event) => setValues((current) => ({ ...current, additional: event.target.checked }))}
          className="size-4 accent-accent"
        />
        Additional (extra, minor or honours): not in the CGPA
      </label>
      <Refusal error={error} />
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" aria-disabled={pending || undefined} className={SMALL_BUTTON}>
          {pending ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={close} className={SMALL_BUTTON}>
          Cancel
        </button>
        {grade && remove ? (
          <button type="button" aria-disabled={pending || undefined} onClick={() => run(() => remove({ id: grade.id }))} className={`${SMALL_BUTTON} ml-auto text-bad`}>
            Delete
          </button>
        ) : null}
      </div>
    </form>
  );
}

/** A semester's courses pasted from a grade card, previewed line by line before they're added. */
export function PasteGrades({ semesterId, letters, add }: { semesterId: string; letters: readonly string[]; add: GradeAction }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const read = parseGradeLines(useDeferredValue(text), letters);
  const { pending, error, run } = useChange(() => {
    setText("");
    setOpen(false);
  });
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={SMALL_BUTTON}>
        Paste from your grade card
      </button>
    );
  }
  return (
    <div className="flex w-full flex-col gap-2">
      <label htmlFor={`${id}-paste`} className={FIELD_LABEL}>
        One course a line: code, name, credits, grade
      </label>
      <textarea
        id={`${id}-paste`}
        value={text}
        rows={5}
        placeholder="CS1010 Discrete Mathematics 3 A"
        aria-describedby={`${id}-read`}
        onChange={(event) => setText(event.target.value)}
        className={`${CONTROL} h-auto py-2 font-mono text-sm`}
      />
      <div id={`${id}-read`} aria-live="polite" className="flex flex-col gap-1 text-xs">
        {read.rows.length > 0 ? <p className="text-text-soft">Read {read.rows.map((row) => `${row.code} ${row.letter}`).join(", ")}.</p> : null}
        {read.problems.map((problem) => (
          <p key={problem} className="flex items-start gap-1.5 text-text-soft">
            <WarnIcon className="mt-0.5 shrink-0 text-warn" />
            {problem}
          </p>
        ))}
      </div>
      <Refusal error={error} />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          aria-disabled={pending || read.rows.length === 0 || undefined}
          onClick={() => read.rows.length > 0 && run(() => add({ semesterId, rows: read.rows }))}
          className={SMALL_BUTTON}
        >
          {pending ? "Adding…" : `Add ${read.rows.length} course${read.rows.length === 1 ? "" : "s"}`}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={SMALL_BUTTON}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/** Delete a semester and its courses, asking once ("Keep it" focused). */
export function DeleteSemester({ semester, courses, remove }: { semester: Semester; courses: number; remove: GradeAction }) {
  const [asking, setAsking] = useState(false);
  const keep = useRef<HTMLButtonElement>(null);
  const { pending, error, run } = useChange();
  if (!asking) {
    return (
      <button
        type="button"
        onClick={() => {
          setAsking(true);
          requestAnimationFrame(() => keep.current?.focus());
        }}
        className={`${SMALL_BUTTON} text-bad`}
      >
        Delete semester
      </button>
    );
  }
  return (
    <div role="group" aria-label={`Delete semester ${semester.number}?`} className="flex flex-wrap items-center gap-2">
      <span>
        Delete semester {semester.number} and its {courses} course{courses === 1 ? "" : "s"}? This can&apos;t be undone.
      </span>
      <button ref={keep} type="button" onClick={() => setAsking(false)} className={SMALL_BUTTON}>
        Keep it
      </button>
      <button type="button" aria-disabled={pending || undefined} onClick={() => run(() => remove({ id: semester.id }))} className={`${SMALL_BUTTON} text-bad`}>
        Delete
      </button>
      <Refusal error={error} />
    </div>
  );
}

/** Add the next semester, with an optional name. */
export function AddSemester({ number, save }: { number: number; save: GradeAction }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const { pending, error, run } = useChange(() => {
    setLabel("");
    setOpen(false);
  });
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={SMALL_BUTTON}>
        Add semester {number}
      </button>
    );
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        run(() => save({ id: null, number, label }));
      }}
      className="flex flex-wrap items-end gap-2"
    >
      <div className="flex min-w-48 flex-col gap-1.5">
        <label htmlFor={`${id}-label`} className={FIELD_LABEL}>
          Semester {number}&apos;s name (optional)
        </label>
        <input id={`${id}-label`} value={label} maxLength={40} placeholder="Jul–Nov 2026" onChange={(event) => setLabel(event.target.value)} className={CONTROL} />
      </div>
      <button type="submit" aria-disabled={pending || undefined} className={SMALL_BUTTON}>
        {pending ? "Adding…" : "Add"}
      </button>
      <button type="button" onClick={() => setOpen(false)} className={SMALL_BUTTON}>
        Cancel
      </button>
      <Refusal error={error} />
    </form>
  );
}
