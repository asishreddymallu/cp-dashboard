import type { Task } from "./model";

export const TASK_SHOWS = ["all", "deadlines", "todos", "contests"] as const;
export type TaskShow = (typeof TASK_SHOWS)[number];

export const SHOW_LABELS: Readonly<Record<TaskShow, string>> = {
  all: "Everything",
  deadlines: "Deadlines",
  todos: "To-dos",
  contests: "Contests",
};

/** The Tasks page's filters, from its URL: a bookmark keeps them. */
export interface TaskFilters {
  /** A course's id, "none" for tasks without one, or null for every task. */
  course: string | null;
  show: TaskShow;
  /** Done tasks (the last 30 days) show too. */
  done: boolean;
}

type Params = Record<string, string | string[] | undefined>;

/** A parameter given once, as a string; anything else is as good as unset. */
const single = (value: string | string[] | undefined) => (typeof value === "string" ? value : null);

export function parseTaskFilters(params: Params): TaskFilters {
  const course = single(params.course);
  const show = single(params.show);
  return {
    course: course !== null && course !== "" && course.length <= 64 ? course : null,
    show: TASK_SHOWS.find((each) => each === show) ?? "all",
    done: single(params.done) === "1",
  };
}

/** Codeforces rounds show with everything or contests only; they have no course, so never under one. */
export function showsContests(filters: TaskFilters): boolean {
  return filters.course === null && (filters.show === "all" || filters.show === "contests");
}

export function filterTasks(tasks: readonly Task[], filters: TaskFilters): Task[] {
  if (filters.show === "contests") return [];
  return tasks.filter(
    (task) =>
      (filters.course === null || (filters.course === "none" ? task.courseId === null : task.courseId === filters.course)) &&
      (filters.show === "all" || (filters.show === "deadlines") === (task.kind !== "task")),
  );
}

/** The filters as a query string, only those set: "course=ds&show=todos&done=1". */
export function taskFiltersQuery(filters: TaskFilters): string {
  const query = new URLSearchParams();
  if (filters.course !== null) query.set("course", filters.course);
  if (filters.show !== "all") query.set("show", filters.show);
  if (filters.done) query.set("done", "1");
  return query.toString();
}
