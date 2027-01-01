import type { Metadata } from "next";
import { Suspense } from "react";
import { ExamBoardView } from "@/components/planner/exam-board";
import { Card } from "@/components/ui/card";
import { LoadError } from "@/components/ui/load-error";
import { examBoard } from "@/lib/planner/exams";
import { loadCourses, loadExams } from "@/lib/planner/load";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Exams" };

/** Quizzes, mid-sems and end-sems by course, with countdowns: pl_tasks of kind quiz or exam, as quick add makes them. */
export default function ExamsPage() {
  return (
    <Suspense fallback={<ExamsSkeleton />}>
      <Exams />
    </Suspense>
  );
}

/**
 * The exams and courses, read with the session (RLS), and the clock the
 * countdowns start from: read once the request has started, never while prerendering.
 */
async function readExams() {
  const supabase = await createClient();
  const now = Date.now();
  const [exams, courses] = await Promise.all([loadExams(supabase), loadCourses(supabase)]);
  return { now, exams, courses };
}

async function Exams() {
  const { now, exams, courses } = await readExams();
  if (!exams.ok || !courses.ok) {
    return (
      <Card title="Quizzes and exams">
        <LoadError error={`Couldn't read your exams: ${!exams.ok ? exams.error : !courses.ok ? courses.error : ""}`} />
      </Card>
    );
  }
  return <ExamBoardView board={examBoard(exams.tasks, courses.courses, now)} courses={courses.courses} now={now} />;
}

function ExamsSkeleton() {
  return (
    <Card title="Quizzes and exams">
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
