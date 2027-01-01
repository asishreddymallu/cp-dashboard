import Link from "next/link";
import { Card } from "@/components/ui/card";
import { LoadError } from "@/components/ui/load-error";
import type { TasksLoad } from "@/lib/planner/load";
import type { Course } from "@/lib/planner/model";
import { DUE_SOON_DAYS, dueSoonItems, isOverdue } from "@/lib/planner/sections";
import { ContestRow } from "./contest-row";
import { QuickAddButton } from "./quick-add-button";
import type { ContestRows } from "./task-sections";
import { TaskRow, type StatusAction } from "./task-row";
import { SECONDARY_BUTTON } from "./ui";

/** Rows shown before "N more on Tasks" (Miller's law: about seven). */
const SHOWN = 7;

interface DueSoonCardProps {
  /** Due soon's tasks, in its order: overdue first, then the next 7 days. */
  load: TasksLoad;
  courses: readonly Course[];
  now: number;
  setStatus: StatusAction;
  /** Codeforces rounds in the Planner, which join the tasks when they start within 7 days. */
  contests?: ContestRows;
}

/** Today's Due soon card (Planner part 1): what's overdue, then what's due or starting in the next 7 days. */
export function DueSoonCard({ load, courses, now, setStatus, contests }: DueSoonCardProps) {
  if (!load.ok) {
    return (
      <Card title="Due soon">
        <LoadError error={`Couldn't read your tasks: ${load.error}`} />
      </Card>
    );
  }
  const overdue = load.tasks.filter((task) => isOverdue(task, now)).length;
  const items = dueSoonItems(load.tasks, contests?.list ?? [], now);
  const shown = items.slice(0, SHOWN);
  const more = items.length - shown.length;
  const byId = new Map(courses.map((course) => [course.id, course]));

  return (
    <Card
      title="Due soon"
      meta={overdue > 0 ? `${overdue} overdue · next ${DUE_SOON_DAYS} days` : `Next ${DUE_SOON_DAYS} days`}
    >
      {shown.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <p className="text-text-muted">Nothing due in the next {DUE_SOON_DAYS} days.</p>
          <QuickAddButton className={SECONDARY_BUTTON}>Add</QuickAddButton>
        </div>
      ) : (
        <ul className="divide-y divide-border-subtle">
          {shown.map((item) =>
            item.type === "contest" ? (
              contests ? <ContestRow key={`cf-${item.contest.contestId}`} contest={item.contest} now={now} decide={contests.decide} /> : null
            ) : (
              <TaskRow
                key={item.task.id}
                task={item.task}
                course={item.task.courseId === null ? null : (byId.get(item.task.courseId) ?? null)}
                now={now}
                editHref={`/tasks?edit=${item.task.id}`}
                setStatus={setStatus}
              />
            ),
          )}
        </ul>
      )}
      <div className="border-t border-border-subtle px-5 py-3">
        <Link href="/tasks" className="rounded-control font-medium text-text-soft hover:text-text">
          {more > 0 ? `${more} more on Tasks` : "All tasks"}
        </Link>
      </div>
    </Card>
  );
}
