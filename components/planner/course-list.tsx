import Link from "next/link";
import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import type { Course } from "@/lib/planner/model";
import { ArchiveButton, type ArchiveAction } from "./course-actions";
import { CourseTag } from "./course-tag";
import { SECONDARY_BUTTON, SMALL_BUTTON } from "./ui";

interface CourseListProps {
  courses: readonly Course[];
  setArchived: ArchiveAction;
}

/** The active courses, each with Edit and Archive; when there are none, what to do. */
export function CourseList({ courses, setArchived }: CourseListProps) {
  return (
    <Card title="Courses" meta={courses.length > 0 ? `${courses.length} active` : undefined}>
      {courses.length === 0 ? (
        <div className="flex flex-col items-start gap-3 px-5 py-4">
          <p className="text-pretty text-text-muted">
            No courses yet. Add the ones you take this semester: quick add matches their short names.
          </p>
          <Link href="/courses?edit=new" className={SECONDARY_BUTTON}>
            Add course
          </Link>
        </div>
      ) : (
        <ul className="divide-y divide-border-subtle">
          {courses.map((course) => (
            <CourseRow key={course.id} course={course}>
              <Link href={`/courses?edit=${course.id}`} aria-label={`Edit ${course.shortName}`} className={SMALL_BUTTON}>
                Edit
              </Link>
              <ArchiveButton course={course} archived={false} setArchived={setArchived} />
            </CourseRow>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Archived courses: out of quick add and the pickers, each with Restore. */
export function ArchivedCourses({ courses, setArchived }: CourseListProps) {
  return (
    <Card title="Archived" meta={`${courses.length} course${courses.length === 1 ? "" : "s"}`}>
      <ul className="divide-y divide-border-subtle">
        {courses.map((course) => (
          <CourseRow key={course.id} course={course}>
            <ArchiveButton course={course} archived setArchived={setArchived} />
          </CourseRow>
        ))}
      </ul>
    </Card>
  );
}

function CourseRow({ course, children }: { course: Course; children: ReactNode }) {
  const details = courseDetails(course);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5">
      <CourseTag course={course} />
      <div className="min-w-0 flex-[1_1_14rem]">
        <p className="font-medium">
          {course.name} <span className="font-mono text-xs text-text-muted">{course.code}</span>
        </p>
        {details ? <p className="text-xs text-text-muted">{details}</p> : null}
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </li>
  );
}

/** "3 credits · Prof. Rao · Slot A · Segments 1–6 · Room A-117", leaving out what isn't set. */
function courseDetails(course: Course): string {
  const segments =
    course.segmentFrom === null || course.segmentTo === null
      ? null
      : course.segmentFrom === course.segmentTo
        ? `Segment ${course.segmentFrom}`
        : `Segments ${course.segmentFrom}–${course.segmentTo}`;
  return [
    course.credits === null ? null : `${course.credits} credit${course.credits === 1 ? "" : "s"}`,
    course.professor,
    course.slot === null ? null : `Slot ${course.slot}`,
    segments,
    course.room === null ? null : `Room ${course.room}`,
  ]
    .filter((part): part is string => part !== null)
    .join(" · ");
}
