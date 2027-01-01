import { DAY_MS, istDay, istWeekStart } from "@/lib/date";
import type { PlannerContest } from "./contests";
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

/** A row of the Tasks page or Due soon: a task, or a Codeforces round in the Planner. */
export type PlannerItem = { type: "task"; task: Task } | { type: "contest"; contest: PlannerContest };

/** The Tasks page's sections with rounds among the tasks. Done holds tasks only. */
export type ItemSections = { [Key in keyof TaskSections]: PlannerItem[] };

const taskItem = (task: Task): PlannerItem => ({ type: "task", task });

/** When a row sorts: a task's due time, a round's start. */
const itemAt = (item: PlannerItem): number => (item.type === "task" ? (item.task.dueAt ?? Infinity) : item.contest.startAt);
const itemName = (item: PlannerItem): string => (item.type === "task" ? item.task.title : item.contest.name);
const byTime = (a: PlannerItem, b: PlannerItem) => itemAt(a) - itemAt(b) || itemName(a).localeCompare(itemName(b));

/** Rounds in the Planner that haven't ended. */
const showing = (contests: readonly PlannerContest[], now: number) =>
  contests.filter((contest) => contest.inPlanner && contest.endAt > now);

/**
 * The Tasks page's sections, with the rounds in the Planner among the tasks:
 * a running round is today's, the others go by their start. A round leaves
 * once it ends, as a quiz does.
 */
export function sectionItems(tasks: readonly Task[], contests: readonly PlannerContest[], now: number): ItemSections {
  const sections = sectionTasks(tasks, now);
  const today = istDay(now);
  const weekEnd = istWeekStart(now).getTime() + 7 * DAY_MS;
  const rounds = showing(contests, now).map((contest) => ({ type: "contest", contest }) as const);
  const merged = (rows: readonly Task[], extra: readonly PlannerItem[]) => [...rows.map(taskItem), ...extra].sort(byTime);

  return {
    overdue: sections.overdue.map(taskItem),
    today: merged(sections.today, rounds.filter(({ contest }) => contest.startAt <= now || istDay(contest.startAt) === today)),
    thisWeek: merged(
      sections.thisWeek,
      rounds.filter(({ contest }) => contest.startAt > now && istDay(contest.startAt) !== today && contest.startAt < weekEnd),
    ),
    later: merged(sections.later, rounds.filter(({ contest }) => contest.startAt >= weekEnd)),
    noDate: sections.noDate.map(taskItem),
    done: sections.done.map(taskItem),
  };
}

/**
 * Due soon's rows: its tasks in the order given (overdue first, then by due
 * time), with the rounds in the Planner starting within 7 days merged in by
 * time, each before the first task due after it starts.
 */
export function dueSoonItems(tasks: readonly Task[], contests: readonly PlannerContest[], now: number): PlannerItem[] {
  const until = now + DUE_SOON_DAYS * DAY_MS;
  const rounds = showing(contests, now)
    .filter((contest) => contest.startAt <= until)
    .sort((a, b) => a.startAt - b.startAt || a.name.localeCompare(b.name));
  const items: PlannerItem[] = [];
  let next = 0;
  for (const task of tasks) {
    while (next < rounds.length && rounds[next]!.startAt < (task.dueAt ?? Infinity)) {
      items.push({ type: "contest", contest: rounds[next]! });
      next += 1;
    }
    items.push(taskItem(task));
  }
  return [...items, ...rounds.slice(next).map((contest): PlannerItem => ({ type: "contest", contest }))];
}
