import { Card } from "@/components/ui/card";
import type { Course, Task } from "@/lib/planner/model";
import { sectionTasks, type TaskSections } from "@/lib/planner/sections";
import { TaskRow, type StatusAction } from "./task-row";

const SECTION_TITLES: ReadonlyArray<[keyof TaskSections, string]> = [
  ["overdue", "Overdue"],
  ["today", "Today"],
  ["thisWeek", "This week"],
  ["later", "Later"],
  ["noDate", "No date"],
];

interface TaskSectionListProps {
  tasks: readonly Task[];
  courses: readonly Course[];
  now: number;
  showDone: boolean;
  /** The Tasks page's address with its filters, ending in "?" or "&": a row's Edit adds edit=<id>. */
  editBase: string;
  setStatus: StatusAction;
}

/** The Tasks page's sections, each a card with its count; empty ones don't show. */
export function TaskSectionList({ tasks, courses, now, showDone, editBase, setStatus }: TaskSectionListProps) {
  const sections = sectionTasks(tasks, now);
  const byId = new Map(courses.map((course) => [course.id, course]));
  const shown = SECTION_TITLES.filter(([key]) => sections[key].length > 0);
  const done = showDone && sections.done.length > 0;

  if (shown.length === 0 && !done) {
    return (
      <Card title="Tasks">
        <p className="px-5 py-4 text-pretty text-text-muted">Nothing to do. Press Q or Add to put something here.</p>
      </Card>
    );
  }

  const list = (title: string, rows: readonly Task[]) => (
    <Card key={title} title={title} meta={String(rows.length)}>
      <ul className="divide-y divide-border-subtle">
        {rows.map((task) => (
          <TaskRow
            key={task.id}
            task={task}
            course={task.courseId === null ? null : (byId.get(task.courseId) ?? null)}
            now={now}
            editHref={`${editBase}edit=${task.id}`}
            setStatus={setStatus}
          />
        ))}
      </ul>
    </Card>
  );

  return (
    <>
      {shown.map(([key, title]) => list(title, sections[key]))}
      {done ? list("Done", sections.done) : null}
    </>
  );
}
