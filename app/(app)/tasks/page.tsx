import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { DeletedNotice } from "@/components/planner/deleted-notice";
import { QuickAddButton } from "@/components/planner/quick-add-button";
import { TaskFilterForm } from "@/components/planner/task-filter-form";
import { TaskForm } from "@/components/planner/task-form";
import { TaskSectionList } from "@/components/planner/task-sections";
import { PRIMARY_BUTTON } from "@/components/planner/ui";
import { Card } from "@/components/ui/card";
import { LoadError } from "@/components/ui/load-error";
import { loadPlannerContests } from "@/lib/planner/contests-load";
import { loadCourses, loadTasks } from "@/lib/planner/load";
import { filterTasks, parseTaskFilters, showsContests, taskFiltersQuery } from "@/lib/planner/task-filters";
import { createClient } from "@/lib/supabase/server";
import { deleteTask, restoreTask, saveTask, setContestDecision, setTaskStatus } from "../planner-actions";

export const metadata: Metadata = { title: "Tasks" };

type SearchParams = PageProps<"/tasks">["searchParams"];

/**
 * Deadlines and to-dos in sections: Overdue, Today, This week, Later, No
 * date, and Done when asked. Filters, the edit form (?edit=<id> or new) and
 * the Undo after a delete (?deleted=<id>) live in the URL.
 */
export default function TasksPage({ searchParams }: PageProps<"/tasks">) {
  return (
    <>
      <PageHeader
        title="Tasks"
        meta="Planner"
        aside={
          <Suspense fallback={null}>
            <AddTask searchParams={searchParams} />
          </Suspense>
        }
      />
      <Suspense fallback={<TasksSkeleton />}>
        <Tasks searchParams={searchParams} />
      </Suspense>
    </>
  );
}

/** A parameter given once, as a short string. */
const single = (value: string | string[] | undefined) =>
  typeof value === "string" && value !== "" && value.length <= 64 ? value : null;

/** Add opens quick add (as q does); gone while the edit form is open, so the page keeps one accent button. */
async function AddTask({ searchParams }: { searchParams: SearchParams }) {
  if (single((await searchParams).edit) !== null) return null;
  return (
    <QuickAddButton className={PRIMARY_BUTTON}>
      Add
      <kbd className="ml-2 hidden rounded-kbd border border-accent-ink/40 px-1.5 font-mono text-xs font-medium md:inline">
        Q
      </kbd>
    </QuickAddButton>
  );
}

/**
 * Tasks, courses and the Codeforces rounds in the Planner, read with the
 * session (RLS), and the clock the sections go by: read once the request has
 * started (createClient waits for it), never while prerendering.
 */
async function readTasks() {
  const supabase = await createClient();
  const now = Date.now();
  const [tasksLoad, coursesLoad, contestsLoad] = await Promise.all([
    loadTasks(supabase, now),
    loadCourses(supabase),
    loadPlannerContests(supabase, now),
  ]);
  return { now, tasksLoad, coursesLoad, contestsLoad };
}

async function Tasks({ searchParams }: { searchParams: SearchParams }) {
  const [params, { now, tasksLoad, coursesLoad, contestsLoad }] = await Promise.all([searchParams, readTasks()]);
  if (!tasksLoad.ok) return <TasksError error={`Couldn't read your tasks: ${tasksLoad.error}`} />;
  if (!coursesLoad.ok) return <TasksError error={`Couldn't read your courses: ${coursesLoad.error}`} />;

  const { tasks } = tasksLoad;
  const { courses } = coursesLoad;
  const filters = parseTaskFilters(params);
  const query = taskFiltersQuery(filters);
  const backHref = query === "" ? "/tasks" : `/tasks?${query}`;
  const edit = single(params.edit);
  const deleted = single(params.deleted);
  const task = edit === null || edit === "new" ? null : (tasks.find((each) => each.id === edit) ?? null);
  const formOpen = edit === "new" || task !== null;
  // The pickers offer active courses, and the task's own course though it's archived.
  const offered = courses.filter((course) => course.archivedAt === null || course.id === task?.courseId);

  return (
    <>
      {deleted !== null ? <DeletedNotice key={deleted} id={deleted} restore={restoreTask} /> : null}
      {formOpen ? (
        <Card title={task ? `Edit ${task.title}` : "Add a task"}>
          <TaskForm
            key={task?.id ?? "new"}
            task={task}
            courses={offered}
            backHref={backHref}
            save={saveTask}
            remove={deleteTask}
          />
        </Card>
      ) : null}
      <TaskFilterForm filters={filters} courses={courses} />
      {showsContests(filters) && !contestsLoad.ok ? (
        <Card title="Codeforces contests">
          <LoadError error={`Couldn't read the contests: ${contestsLoad.error}`} />
        </Card>
      ) : null}
      <TaskSectionList
        tasks={filterTasks(tasks, filters)}
        courses={courses}
        now={now}
        showDone={filters.done}
        editBase={query === "" ? "/tasks?" : `/tasks?${query}&`}
        setStatus={setTaskStatus}
        contests={{
          list: showsContests(filters) && contestsLoad.ok ? contestsLoad.contests : [],
          decide: setContestDecision,
        }}
      />
    </>
  );
}

function TasksError({ error }: { error: string }) {
  return (
    <Card title="Tasks">
      <LoadError error={error} />
    </Card>
  );
}

function TasksSkeleton() {
  return (
    <Card title="Tasks">
      <ul aria-hidden className="divide-y divide-border-subtle">
        {[0, 1, 2, 3].map((row) => (
          <li key={row} className="flex items-center gap-4 px-5 py-3.5">
            <span className="size-4 rounded-kbd bg-surface-active motion-safe:animate-pulse" />
            <span className="h-4 w-56 rounded-kbd bg-surface-active motion-safe:animate-pulse" />
          </li>
        ))}
      </ul>
    </Card>
  );
}
