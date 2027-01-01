"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { CONTROL, FIELD_LABEL, SMALL_BUTTON, SMALL_OFF_BUTTON } from "@/components/planner/ui";
import { quickCourseInput } from "@/lib/planner/course-form";
import { COURSE_COLOURS } from "@/lib/planner/model";
import type { ClassroomCourseView } from "@/lib/google/sync-status";

type Reply = { ok: true } | { ok: false; error: string };

interface ClassroomCourseActionsProps {
  course: ClassroomCourseView;
  /** Active Kernel courses, to link to; and the colours they take. */
  kernelCourses: readonly { id: string; shortName: string; name: string; colour: (typeof COURSE_COLOURS)[number] }[];
  off: boolean;
  decide: (classroomId: string, decision: "auto" | "include" | "skip") => Promise<Reply>;
  link: (classroomId: string, courseId: string | null) => Promise<Reply>;
  add: (classroomId: string, input: unknown) => Promise<Reply>;
}

/** Without the code or the separators round it: "CS2323 Computer Architecture" is "Computer Architecture". */
function nameWithout(code: string | null, name: string): string {
  const rest = code ? name.replace(new RegExp(`${code.slice(0, -4)}\\s*-?\\s*${code.slice(-4)}`, "i"), "") : name;
  return rest.replace(/^[\s:\-–|]+|[\s:\-–|]+$/g, "").slice(0, 120) || name.slice(0, 120);
}

/**
 * A Classroom course's choices: include or skip it whatever the filter says
 * (or give it back to the filter), and, in this semester without a Kernel
 * course, link it to one or add it as one, as quick add does.
 */
export function ClassroomCourseActions({ course, kernelCourses, off, decide, link, add }: ClassroomCourseActionsProps) {
  const router = useRouter();
  const id = useId();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [linkTo, setLinkTo] = useState(kernelCourses[0]?.id ?? "");
  const [fields, setFields] = useState({ code: course.suggestedCode ?? "", name: nameWithout(course.suggestedCode, course.name), shortName: "" });

  const act = (run: () => Promise<Reply>) => {
    if (off || pending) return;
    setError(null);
    startTransition(async () => {
      const result = await run();
      if (!result.ok) setError(result.error);
      else {
        setAdding(false);
        router.refresh();
      }
    });
  };
  const next = course.decision !== "auto" ? "auto" : course.importing ? "skip" : "include";
  const label = next === "auto" ? "Let the filter decide" : next === "skip" ? "Skip" : "Include";
  const button = off ? SMALL_OFF_BUTTON : SMALL_BUTTON;
  const colour = COURSE_COLOURS.find((each) => !kernelCourses.some((kernel) => kernel.colour === each)) ?? COURSE_COLOURS[0];

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => act(() => decide(course.classroomId, next))} aria-disabled={off || pending || undefined} className={button}>
          {label}
        </button>
        {course.importing && !course.linked ? (
          <>
            {kernelCourses.length > 0 ? (
              <>
                <select aria-label={`Kernel course for ${course.name}`} value={linkTo} onChange={(event) => setLinkTo(event.target.value)} className={`${CONTROL} h-9 w-auto`}>
                  {kernelCourses.map((kernel) => (
                    <option key={kernel.id} value={kernel.id}>
                      {kernel.shortName} · {kernel.name}
                    </option>
                  ))}
                </select>
                <button type="button" onClick={() => act(() => link(course.classroomId, linkTo))} aria-disabled={off || pending || undefined} className={button}>
                  Link
                </button>
              </>
            ) : null}
            <button type="button" onClick={() => !off && setAdding((open) => !open)} aria-disabled={off || undefined} aria-expanded={adding} className={button}>
              Add as a course
            </button>
          </>
        ) : null}
      </div>
      {adding ? (
        <div role="group" aria-label={`New course from ${course.name}`} className="grid gap-3 rounded-control border border-border p-3 sm:grid-cols-3">
          {(["code", "name", "shortName"] as const).map((field) => (
            <div key={field} className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor={`${id}-${field}`} className={FIELD_LABEL}>
                {field === "code" ? "Code" : field === "name" ? "Name" : "Short name"}
              </label>
              <input
                id={`${id}-${field}`}
                value={fields[field]}
                maxLength={field === "name" ? 120 : field === "code" ? 14 : 8}
                autoComplete="off"
                onChange={(event) => setFields((current) => ({ ...current, [field]: event.target.value }))}
                className={CONTROL}
              />
            </div>
          ))}
          <button
            type="button"
            onClick={() => act(() => add(course.classroomId, quickCourseInput(fields, colour)))}
            aria-disabled={pending || undefined}
            className={`${SMALL_BUTTON} justify-self-start sm:col-span-3`}
          >
            {pending ? "Adding…" : "Add course and import"}
          </button>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-pretty text-bad">
          {error}
        </p>
      ) : null}
    </div>
  );
}
