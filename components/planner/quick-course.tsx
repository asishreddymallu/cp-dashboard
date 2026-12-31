"use client";

import { useState, useTransition, type KeyboardEvent } from "react";
import { CrossIcon } from "@/components/ui/icons";
import type { PlannerChange } from "@/lib/planner/change";
import { newCourseFields, nextColour, quickCourseInput, type QuickCourseFields } from "@/lib/planner/course-form";
import type { Course } from "@/lib/planner/model";
import { CONTROL, FIELD_LABEL, SMALL_BUTTON } from "./ui";

interface QuickCourseProps {
  /** Quick add's id prefix, for the fields' ids. */
  idPrefix: string;
  /** The course as the line named it: "CA", or a code like "ma1110". */
  word: string;
  /** Your active courses, for the new one's colour. */
  courses: readonly Course[];
  saveCourse: (input: unknown) => Promise<PlannerChange>;
  /** Called with the new course's id once it's saved: quick add picks it. */
  onAdded: (id: string) => Promise<void>;
}

/**
 * Quick add's way to add a course the line named that you haven't added
 * ("CA quiz 2" with no CA): a button, then the three fields a course needs,
 * without leaving the task you're adding.
 */
export function QuickCourse(props: QuickCourseProps) {
  const [open, setOpen] = useState(false);
  // Once Cancel closes the fields, the button takes focus back as it returns.
  const [wasOpen, setWasOpen] = useState(false);

  if (open) return <NewCourseForm {...props} onCancel={() => setOpen(false)} />;
  return (
    <button
      type="button"
      autoFocus={wasOpen}
      onClick={() => {
        setOpen(true);
        setWasOpen(true);
      }}
      className={`${SMALL_BUTTON} self-start`}
    >
      Add {props.word} as a course
    </button>
  );
}

interface NewCourseFormProps extends QuickCourseProps {
  onCancel: () => void;
}

const FIELDS = [
  { name: "code", label: "Code", placeholder: "CS2323", maxLength: 14 },
  { name: "name", label: "Name", placeholder: "Computer Architecture", maxLength: 120 },
  { name: "shortName", label: "Short name", placeholder: "CA", maxLength: 8 },
] as const;

/**
 * The new course's code, name and short name, filled in from the word where
 * it can be. Its colour is the next free one; the rest is for the Courses
 * page. Enter adds the course, not the task.
 */
export function NewCourseForm({ idPrefix, word, courses, saveCourse, onAdded, onCancel }: NewCourseFormProps) {
  const [start] = useState(() => newCourseFields(word));
  const [fields, setFields] = useState<QuickCourseFields>({ ...start, name: "" });
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const id = (name: string) => `${idPrefix}-new-course-${name}`;
  const firstEmpty = start.code === "" ? "code" : "name";

  const add = () => {
    if (pending) return;
    startTransition(async () => {
      const result = await saveCourse(quickCourseInput(fields, nextColour(courses)));
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setError(null);
      await onAdded(result.id);
    });
  };

  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    // Quick add's form would take Enter as "add the task".
    event.preventDefault();
    event.stopPropagation();
    add();
  };

  return (
    <div role="group" aria-label={`New course ${word}`} className="flex flex-col gap-3 rounded-control border border-border p-3">
      <div className="grid gap-3 sm:grid-cols-3">
        {FIELDS.map((field) => (
          <div key={field.name} className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor={id(field.name)} className={FIELD_LABEL}>
              {field.label}
            </label>
            <input
              id={id(field.name)}
              value={fields[field.name]}
              maxLength={field.maxLength}
              placeholder={field.placeholder}
              autoComplete="off"
              autoCapitalize={field.name === "name" ? "words" : "characters"}
              spellCheck={field.name === "name"}
              autoFocus={field.name === firstEmpty}
              onChange={(event) => setFields((current) => ({ ...current, [field.name]: event.target.value }))}
              onKeyDown={onKey}
              className={CONTROL}
            />
          </div>
        ))}
      </div>
      <p className="text-xs text-text-muted">Credits, professor and colour can be changed on Courses.</p>
      {error ? (
        <p role="alert" className="flex items-start gap-2 text-bad">
          <CrossIcon className="mt-0.75 shrink-0" />
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={add} aria-disabled={pending || undefined} className={SMALL_BUTTON}>
          {pending ? "Adding…" : "Add course"}
        </button>
        <button type="button" onClick={onCancel} className={SMALL_BUTTON}>
          Cancel
        </button>
      </div>
    </div>
  );
}
