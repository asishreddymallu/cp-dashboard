"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { CrossIcon } from "@/components/ui/icons";
import type { PlannerChange } from "@/lib/planner/change";
import { courseInputFrom, nextColour } from "@/lib/planner/course-form";
import { COURSE_COLOURS, type Course } from "@/lib/planner/model";
import { COLOUR_NAMES, CourseDot } from "./course-tag";
import { CONTROL, FIELD_LABEL, PRIMARY_BUTTON, SECONDARY_BUTTON, SMALL_BUTTON } from "./ui";

const SEGMENTS = [1, 2, 3, 4, 5, 6] as const;

interface CourseFormProps {
  /** The course to edit, or null to add one. */
  course: Course | null;
  /** Every course, for the next free colour. */
  courses: readonly Course[];
  save: (input: unknown) => Promise<PlannerChange>;
  /** Deletes the course being edited; one with marks or tasks says what's in the way. */
  remove?: (input: unknown) => Promise<PlannerChange>;
}

/**
 * Adds or edits a course. Code, name and short name are needed; slot,
 * segments and room are there for Planner part 2. Saved, it goes back to
 * the list; refused, it says why under the buttons.
 */
export function CourseForm({ course, courses, save, remove }: CourseFormProps) {
  const router = useRouter();
  const id = useId();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  /** Delete asks once: it can't be undone. */
  const [asking, setAsking] = useState(false);
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (asking) keep.current?.focus();
  }, [asking]);
  const colour = course?.colour ?? nextColour(courses);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    const input = courseInputFrom(new FormData(event.currentTarget), course?.id ?? null);
    setError(null);
    startTransition(async () => {
      const result = await save(input);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.push("/courses");
      router.refresh();
    });
  };

  const deleteIt = () => {
    if (pending || !course || !remove) return;
    setAsking(false);
    setError(null);
    startTransition(async () => {
      const result = await remove({ id: course.id });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.push("/courses");
      router.refresh();
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 px-5 py-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={`${id}-code`} label="Code" hint="Like CS2233">
          <input
            id={`${id}-code`}
            name="code"
            required
            maxLength={14}
            autoComplete="off"
            autoCapitalize="characters"
            autoFocus
            defaultValue={course?.code}
            className={CONTROL}
          />
        </Field>
        <Field id={`${id}-name`} label="Name">
          <input id={`${id}-name`} name="name" required maxLength={120} defaultValue={course?.name} className={CONTROL} />
        </Field>
        <Field id={`${id}-short`} label="Short name" hint="What quick add matches, like DS">
          <input
            id={`${id}-short`}
            name="shortName"
            required
            maxLength={8}
            autoComplete="off"
            defaultValue={course?.shortName}
            className={CONTROL}
          />
        </Field>
        <Field id={`${id}-credits`} label="Credits">
          <input
            id={`${id}-credits`}
            name="credits"
            type="number"
            inputMode="decimal"
            min={0}
            max={20}
            step={0.5}
            defaultValue={course?.credits ?? ""}
            className={CONTROL}
          />
        </Field>
        <Field id={`${id}-professor`} label="Professor">
          <input
            id={`${id}-professor`}
            name="professor"
            maxLength={120}
            defaultValue={course?.professor ?? ""}
            className={CONTROL}
          />
        </Field>
        <Field id={`${id}-room`} label="Room">
          <input id={`${id}-room`} name="room" maxLength={40} defaultValue={course?.room ?? ""} className={CONTROL} />
        </Field>
        <Field id={`${id}-slot`} label="Slot" hint="Optional until the timetable comes, in Planner part 2">
          <input
            id={`${id}-slot`}
            name="slot"
            maxLength={4}
            autoComplete="off"
            autoCapitalize="characters"
            defaultValue={course?.slot ?? ""}
            className={CONTROL}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field id={`${id}-from`} label="First segment">
            <SegmentSelect id={`${id}-from`} name="segmentFrom" value={course?.segmentFrom ?? null} />
          </Field>
          <Field id={`${id}-to`} label="Last segment">
            <SegmentSelect id={`${id}-to`} name="segmentTo" value={course?.segmentTo ?? null} />
          </Field>
        </div>
      </div>

      <fieldset className="flex flex-col gap-1.5">
        <legend className={`${FIELD_LABEL} mb-1.5`}>Colour</legend>
        <div className="flex flex-wrap gap-2">
          {COURSE_COLOURS.map((each) => (
            <label
              key={each}
              className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-control border border-border-strong px-3 has-checked:border-text-muted has-checked:bg-surface-active has-focus-visible:outline-2 has-focus-visible:outline-accent"
            >
              <input type="radio" name="colour" value={each} defaultChecked={each === colour} className="sr-only" />
              <CourseDot colour={each} />
              {COLOUR_NAMES[each]}
            </label>
          ))}
        </div>
      </fieldset>

      {error ? (
        <p role="alert" className="flex items-start gap-2 text-bad">
          <CrossIcon className="mt-0.75 shrink-0" />
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" aria-disabled={pending || undefined} className={PRIMARY_BUTTON}>
          {pending ? "Saving…" : course ? "Save changes" : "Add course"}
        </button>
        <Link href="/courses" className={SECONDARY_BUTTON}>
          Cancel
        </Link>
        {course && remove && !asking ? (
          <button type="button" aria-disabled={pending || undefined} onClick={() => setAsking(true)} className={`${SMALL_BUTTON} ml-auto text-bad`}>
            Delete
          </button>
        ) : null}
        {course && remove && asking ? (
          <div role="group" aria-label={`Delete ${course.shortName}?`} className="ml-auto flex flex-wrap items-center gap-2">
            <span>Delete {course.shortName}? This can&apos;t be undone.</span>
            <button ref={keep} type="button" onClick={() => setAsking(false)} className={SMALL_BUTTON}>
              Keep it
            </button>
            <button type="button" aria-disabled={pending || undefined} onClick={deleteIt} className={`${SMALL_BUTTON} text-bad`}>
              Delete
            </button>
          </div>
        ) : null}
      </div>
    </form>
  );
}

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className={FIELD_LABEL}>
        {label}
      </label>
      {children}
      {hint ? <p className="text-xs text-text-muted">{hint}</p> : null}
    </div>
  );
}

function SegmentSelect({ id, name, value }: { id: string; name: string; value: number | null }) {
  return (
    <select id={id} name={name} defaultValue={value === null ? "" : String(value)} className={CONTROL}>
      <option value="">None</option>
      {SEGMENTS.map((segment) => (
        <option key={segment} value={segment}>
          {segment}
        </option>
      ))}
    </select>
  );
}
