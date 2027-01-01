"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { Card } from "@/components/ui/card";
import { cgpaOf, formatGpa, neededThisSemester, projection, type Grade, type GradePoint, type Needed, type Semester } from "@/lib/planner/cgpa";
import { CONTROL, FIELD_LABEL } from "./ui";

/** A course this semester, as the calculator needs it. */
export interface ThisSemesterCourse {
  code: string;
  shortName: string;
  credits: number | null;
}

interface CgpaTargetProps {
  semesters: readonly Semester[];
  grades: readonly Grade[];
  scale: readonly GradePoint[];
  courses: readonly ThisSemesterCourse[];
}

/** The answer for a target, in words. */
export function neededLine(needed: Needed, target: number, credits: number): string {
  switch (needed.kind) {
    case "needs":
      return `You need an SGPA of ${needed.sgpa.toFixed(2)} this semester, over ${credits} credits.`;
    case "anyPass":
      return `Passing every course (an SGPA of ${needed.sgpa.toFixed(2)}) keeps you at ${target.toFixed(2)} or above.`;
    case "already":
      return `You stay at ${target.toFixed(2)} or above whatever this semester brings.`;
    case "outOfReach":
      return `Out of reach this semester: the most it can bring you to is ${formatGpa(needed.best)}.`;
    case "noCredits":
      return "Give this semester's courses their credits on Courses to work it out.";
  }
}

/**
 * What this semester needs for a target CGPA, and what the grades you
 * expect would make of it. This semester is your active courses with
 * credits; a course taken again replaces its past grade.
 */
export function CgpaTarget({ semesters, grades, scale, courses }: CgpaTargetProps) {
  const id = useId();
  const [target, setTarget] = useState("");
  const [expected, setExpected] = useState<Record<string, string>>({});
  const counted = courses.filter((course): course is ThisSemesterCourse & { credits: number } => course.credits !== null && course.credits > 0);
  const credits = counted.reduce((sum, course) => sum + course.credits, 0);
  const past = cgpaOf(semesters, grades, scale, new Set(counted.map((course) => course.code)));
  const targetValue = Number(target.trim().replace(",", "."));
  const targetOk = target.trim() !== "" && Number.isFinite(targetValue) && targetValue > 0 && targetValue <= 10;
  const projected = projection(
    semesters,
    grades,
    scale,
    counted.map((course) => ({ code: course.code, credits: course.credits, letter: expected[course.code] ?? "" })),
  );
  const missing = courses.length - counted.length;

  return (
    <Card title="This semester" meta={`${credits} credits in ${counted.length} course${counted.length === 1 ? "" : "s"}`}>
      <div className="flex flex-col gap-4 px-5 py-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex w-40 flex-col gap-1.5">
            <label htmlFor={`${id}-target`} className={FIELD_LABEL}>
              Target CGPA
            </label>
            <input
              id={`${id}-target`}
              value={target}
              inputMode="decimal"
              maxLength={5}
              placeholder="8.5"
              aria-describedby={`${id}-answer`}
              onChange={(event) => setTarget(event.target.value)}
              className={CONTROL}
            />
          </div>
          <p id={`${id}-answer`} aria-live="polite" className="min-w-0 flex-[1_1_18rem] pb-2 text-pretty">
            {target.trim() === ""
              ? "Type a target to see the SGPA it needs."
              : targetOk
                ? neededLine(neededThisSemester(past, credits, targetValue), targetValue, credits)
                : "A target is a CGPA above 0, at most 10."}
          </p>
        </div>
        {missing > 0 ? (
          <p className="text-pretty text-text-muted">
            {missing} course{missing === 1 ? " has" : "s have"} no credits yet, so {missing === 1 ? "it isn't" : "they aren't"} counted:{" "}
            <Link href="/courses" className="rounded-control underline underline-offset-2 hover:text-text">
              add them on Courses
            </Link>
            .
          </p>
        ) : null}
      </div>
      {counted.length > 0 ? (
        <div className="border-t border-border-subtle px-5 py-4">
          <p className={FIELD_LABEL}>Grades you expect</p>
          <ul className="mt-2 grid gap-2 sm:grid-cols-3">
            {counted.map((course) => (
              <li key={course.code} className="flex items-center gap-2">
                <label htmlFor={`${id}-${course.code}`} className="min-w-0 flex-1 truncate">
                  {course.shortName} <span className="text-xs text-text-muted">{course.credits} cr</span>
                </label>
                <select
                  id={`${id}-${course.code}`}
                  value={expected[course.code] ?? ""}
                  onChange={(event) => setExpected((current) => ({ ...current, [course.code]: event.target.value }))}
                  className={`${CONTROL} h-9 w-20`}
                >
                  <option value="">–</option>
                  {scale
                    .filter((grade) => grade.points !== null)
                    .map((grade) => (
                      <option key={grade.letter} value={grade.letter}>
                        {grade.letter}
                      </option>
                    ))}
                </select>
              </li>
            ))}
          </ul>
          <p aria-live="polite" className="mt-3 font-medium">
            {projected.sgpa.value === null
              ? "Pick grades to see where they'd leave you."
              : `SGPA ${formatGpa(projected.sgpa.value)} · CGPA after it ${formatGpa(projected.cgpa.value ?? 0)}`}
          </p>
        </div>
      ) : null}
    </Card>
  );
}
