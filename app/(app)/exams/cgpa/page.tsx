import type { Metadata } from "next";
import { Suspense } from "react";
import { CgpaView } from "@/components/planner/cgpa-view";
import { Card } from "@/components/ui/card";
import { LoadError } from "@/components/ui/load-error";
import { loadGrades } from "@/lib/planner/grades-load";
import { loadCourses } from "@/lib/planner/load";
import { createClient } from "@/lib/supabase/server";
import { addPastedGrades, deleteGrade, deleteSemester, saveGrade, saveSemester, setGradePoints } from "../../grade-actions";

export const metadata: Metadata = { title: "CGPA" };

/** Past semesters' grades, the CGPA (IITH's 10-point scale), and what this semester needs for a target. */
export default function CgpaPage() {
  return (
    <Suspense fallback={<CgpaSkeleton />}>
      <Cgpa />
    </Suspense>
  );
}

/** The grades and this semester's courses, read with the session (RLS). */
async function readGrades() {
  const supabase = await createClient();
  const [grades, courses] = await Promise.all([loadGrades(supabase), loadCourses(supabase)]);
  return { grades, courses };
}

async function Cgpa() {
  const { grades, courses } = await readGrades();
  if (!grades.ok || !courses.ok) {
    return (
      <Card title="CGPA">
        <LoadError error={`Couldn't read your grades: ${!grades.ok ? grades.error : !courses.ok ? courses.error : ""}`} />
      </Card>
    );
  }
  return (
    <CgpaView
      scale={grades.scale}
      semesters={grades.semesters}
      grades={grades.grades}
      courses={courses.courses
        .filter((course) => course.archivedAt === null)
        .map((course) => ({ code: course.code, shortName: course.shortName, credits: course.credits }))}
      actions={{ saveSemester, deleteSemester, saveGrade, deleteGrade, addPasted: addPastedGrades, setPoints: setGradePoints }}
    />
  );
}

function CgpaSkeleton() {
  return (
    <Card title="CGPA">
      <div aria-hidden className="px-5 py-4">
        <span className="block h-9 w-24 rounded-kbd bg-surface-active motion-safe:animate-pulse" />
      </div>
    </Card>
  );
}
