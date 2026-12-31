import { DAY_MS, istDay, istWeekStart } from "@/lib/date";
import { isEvent, type Task } from "./model";

/** The Tasks page's sections (decision 1 of the Planner part 1 plan). */
export interface TaskSections {
  overdue: Task[];
  today: Task[];
  /** After today, to Sunday 23:59 India time. */
  thisWeek: Task[];
  later: Task[];
  noDate: Task[];
  /** Done, and quizzes or exams whose time has passed, newest first. */
  done: Task[];
}

/** How far ahead the Due soon card on Today looks. */
export const DUE_SOON_DAYS = 7;

export type DatedTask = Task & { dueAt: number };

const hasDue = (task: Task): task is DatedTask => task.dueAt !== null;
const isOpen = (task: Task) => task.status !== "done";

/** A quiz or exam whose time has come: it happened, whether or not it was ticked off. */
export function hasHappened(task: Task, now: number): boolean {
  return isEvent(task.kind) && task.dueAt !== null && task.dueAt <= now;
}

/** Open work to hand in whose due time has passed. */
export function isOverdue(task: Task, now: number): boolean {
  return isOpen(task) && !isEvent(task.kind) && task.dueAt !== null && task.dueAt < now;
}

const byDue = (a: DatedTask, b: DatedTask) => a.dueAt - b.dueAt || a.title.localeCompare(b.title);
const finishedAt = (task: Task) => task.doneAt ?? task.dueAt ?? task.createdAt;

/** Sorts tasks into the Tasks page's sections, in India time. */
export function sectionTasks(tasks: readonly Task[], now: number): TaskSections {
  const today = istDay(now);
  const weekEnd = istWeekStart(now).getTime() + 7 * DAY_MS;
  const open = tasks.filter((task) => isOpen(task) && !hasHappened(task, now));
  const dated = open.filter(hasDue).sort(byDue);
  const upcoming = dated.filter((task) => !isOverdue(task, now));

  return {
    overdue: dated.filter((task) => isOverdue(task, now)),
    today: upcoming.filter((task) => istDay(task.dueAt) === today),
    thisWeek: upcoming.filter((task) => istDay(task.dueAt) !== today && task.dueAt < weekEnd),
    later: upcoming.filter((task) => task.dueAt >= weekEnd),
    noDate: open
      .filter((task) => task.dueAt === null)
      .sort(
        (a, b) =>
          Number(b.status === "doing") - Number(a.status === "doing") ||
          a.createdAt - b.createdAt ||
          a.title.localeCompare(b.title),
      ),
    done: tasks
      .filter((task) => !isOpen(task) || hasHappened(task, now))
      .sort((a, b) => finishedAt(b) - finishedAt(a)),
  };
}

/** The Due soon card: overdue first, oldest first, then what's due in the next 7 days. */
export function dueSoon(tasks: readonly Task[], now: number): DatedTask[] {
  const until = now + DUE_SOON_DAYS * DAY_MS;
  return tasks
    .filter((task) => isOpen(task) && !hasHappened(task, now))
    .filter(hasDue)
    .filter((task) => isOverdue(task, now) || task.dueAt <= until)
    .sort(byDue);
}
