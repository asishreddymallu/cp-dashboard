import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { MarksCard } from "@/components/planner/marks-card";
import { SECONDARY_BUTTON } from "@/components/planner/ui";
import { Card } from "@/components/ui/card";
import { LoadError } from "@/components/ui/load-error";
import { loadCourses, loadExams, loadMarks } from "@/lib/planner/load";
import { createClient } from "@/lib/supabase/server";
import { deleteMark, saveMark } from "../../planner-actions";

export const metadata: Metadata = { title: "Marks" };

/** Marks per course: score out of a maximum and a weight per assessment, with each course's running total. */
export default function MarksPage() {
  return (
    <Suspense fallback={<MarksSkeleton />}>
      <Marks />
    </Suspense>
  );
}

/** Courses, marks and quizzes and exams, read with the session (RLS). */
async function readMarks() {
  const supabase = await createClient();
  const [courses, marks, exams] = await Promise.all([loadCourses(supabase), loadMarks(supabase), loadExams(supabase)]);
  return { courses, marks, exams };
}

async function Marks() {
  const { courses, marks, exams } = await readMarks();
  const failed = [courses, marks, exams].find((load) => !load.ok);
  if (failed && !failed.ok) {
    return (
      <Card title="Marks">
        <LoadError error={`Couldn't read your marks: ${failed.error}`} />
      </Card>
    );
  }
  if (!courses.ok || !marks.ok || !exams.ok) return null;

  // Active courses, then archived ones that have marks.
  const shown = courses.courses.filter((course) => course.archivedAt === null || marks.marks.some((mark) => mark.courseId === course.id));
  if (shown.length === 0) {
    return (
      <Card title="Marks">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <p className="text-pretty text-text-muted">Add your courses first: marks go under them.</p>
          <Link href="/courses?edit=new" className={SECONDARY_BUTTON}>
            Add a course
          </Link>
        </div>
      </Card>
    );
  }
  return (
    <>
      {shown.map((course) => (
        <MarksCard
          key={course.id}
          course={course}
          marks={marks.marks.filter((mark) => mark.courseId === course.id)}
          exams={exams.tasks.filter((task) => task.courseId === course.id)}
          save={saveMark}
          remove={deleteMark}
        />
      ))}
    </>
  );
}

function MarksSkeleton() {
  return (
    <Card title="Marks">
      <ul aria-hidden className="divide-y divide-border-subtle">
        {[0, 1, 2].map((row) => (
          <li key={row} className="flex items-center gap-4 px-5 py-3.5">
            <span className="h-4 w-56 rounded-kbd bg-surface-active motion-safe:animate-pulse" />
          </li>
        ))}
      </ul>
    </Card>
  );
}
