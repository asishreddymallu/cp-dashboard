import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { CourseForm } from "@/components/planner/course-form";
import { ArchivedCourses, CourseList } from "@/components/planner/course-list";
import { PRIMARY_BUTTON } from "@/components/planner/ui";
import { Card } from "@/components/ui/card";
import { LoadError } from "@/components/ui/load-error";
import { loadCourses } from "@/lib/planner/load";
import { createClient } from "@/lib/supabase/server";
import { deleteCourse, saveCourse, setCourseArchived } from "../planner-actions";

export const metadata: Metadata = { title: "Courses" };

/**
 * The Planner's courses: add, edit and archive them by hand. The form opens
 * from the URL (?edit=new or ?edit=<id>), so Back closes it.
 */
export default function CoursesPage({ searchParams }: PageProps<"/courses">) {
  return (
    <>
      <PageHeader
        title="Courses"
        meta="Planner"
        aside={
          <Suspense fallback={null}>
            <AddCourse searchParams={searchParams} />
          </Suspense>
        }
      />
      <Suspense fallback={<CoursesSkeleton />}>
        <Courses searchParams={searchParams} />
      </Suspense>
    </>
  );
}

/** The edit parameter: "new", a course's id, or none. */
async function editing(searchParams: PageProps<"/courses">["searchParams"]): Promise<string | null> {
  const { edit } = await searchParams;
  const value = Array.isArray(edit) ? edit[0] : edit;
  return value && value.length <= 64 ? value : null;
}

/** Add course: the page's one accent button, gone while the form is open. */
async function AddCourse({ searchParams }: { searchParams: PageProps<"/courses">["searchParams"] }) {
  if ((await editing(searchParams)) !== null) return null;
  return (
    <Link href="/courses?edit=new" className={PRIMARY_BUTTON}>
      Add course
    </Link>
  );
}

async function Courses({ searchParams }: { searchParams: PageProps<"/courses">["searchParams"] }) {
  const [edit, load] = await Promise.all([editing(searchParams), createClient().then(loadCourses)]);
  if (!load.ok) {
    return (
      <Card title="Courses">
        <LoadError error={`Couldn't read your courses: ${load.error}`} />
      </Card>
    );
  }
  const active = load.courses.filter((course) => course.archivedAt === null);
  const archived = load.courses.filter((course) => course.archivedAt !== null);
  const course = edit === null || edit === "new" ? null : (load.courses.find((each) => each.id === edit) ?? null);
  const formOpen = edit === "new" || course !== null;

  return (
    <>
      {formOpen ? (
        <Card title={course ? `Edit ${course.shortName}` : "Add a course"}>
          <CourseForm key={course?.id ?? "new"} course={course} courses={load.courses} save={saveCourse} remove={deleteCourse} />
        </Card>
      ) : null}
      <CourseList courses={active} setArchived={setCourseArchived} />
      {archived.length > 0 ? <ArchivedCourses courses={archived} setArchived={setCourseArchived} /> : null}
    </>
  );
}

function CoursesSkeleton() {
  return (
    <Card title="Courses">
      <ul aria-hidden className="divide-y divide-border-subtle">
        {[0, 1, 2].map((row) => (
          <li key={row} className="flex items-center gap-4 px-5 py-3.5">
            <span className="h-4 w-12 rounded-kbd bg-surface-active motion-safe:animate-pulse" />
            <span className="h-4 w-48 rounded-kbd bg-surface-active motion-safe:animate-pulse" />
          </li>
        ))}
      </ul>
    </Card>
  );
}
