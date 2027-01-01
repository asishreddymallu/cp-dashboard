import { Card } from "@/components/ui/card";
import type { PlannerContest } from "@/lib/planner/contests";
import type { Course, Task } from "@/lib/planner/model";
import { sectionItems, type PlannerItem, type TaskSections } from "@/lib/planner/sections";
import { ContestRow, type ContestDecisionAction } from "./contest-row";
import { TaskRow, type StatusAction } from "./task-row";

/** Codeforces rounds to show among the tasks, and Skip's action. */
export interface ContestRows {
  list: readonly PlannerContest[];
  decide: ContestDecisionAction;
}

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
  contests?: ContestRows;
}

/** The Tasks page's sections, each a card with its count; empty ones don't show. Rounds sit among the tasks. */
export function TaskSectionList({ tasks, courses, now, showDone, editBase, setStatus, contests }: TaskSectionListProps) {
  const sections = sectionItems(tasks, contests?.list ?? [], now);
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

  const list = (title: string, rows: readonly PlannerItem[]) => (
    <Card key={title} title={title} meta={String(rows.length)}>
      <ul className="divide-y divide-border-subtle">
        {rows.map((item) =>
          item.type === "contest" ? (
            contests ? <ContestRow key={`cf-${item.contest.contestId}`} contest={item.contest} now={now} decide={contests.decide} /> : null
          ) : (
            <TaskRow
              key={item.task.id}
              task={item.task}
              course={item.task.courseId === null ? null : (byId.get(item.task.courseId) ?? null)}
              now={now}
              editHref={`${editBase}edit=${item.task.id}`}
              setStatus={setStatus}
            />
          ),
        )}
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
