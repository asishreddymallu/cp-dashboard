import { describe, expect, it } from "vitest";
import type { Task } from "./model";
import { filterTasks, parseTaskFilters, taskFiltersQuery } from "./task-filters";

const task = (id: string, courseId: string | null, kind: Task["kind"]): Task => ({
  id,
  courseId,
  kind,
  title: id,
  dueAt: null,
  dueAllDay: false,
  estimateMinutes: null,
  status: "todo",
  doneAt: null,
  notes: null,
  source: "manual",
  createdAt: 0,
});

const TASKS = [task("ds-quiz", "ds", "quiz"), task("ds-read", "ds", "task"), task("chores", null, "task")];

describe("parseTaskFilters", () => {
  it("reads the course, what to show, and whether done tasks show", () => {
    expect(parseTaskFilters({ course: "ds", show: "deadlines", done: "1" })).toEqual({
      course: "ds",
      show: "deadlines",
      done: true,
    });
  });

  it("falls back to everything for values it doesn't know", () => {
    expect(parseTaskFilters({ course: "", show: "everything", done: ["0", "1"] })).toEqual({
      course: null,
      show: "all",
      done: false,
    });
  });
});

describe("filterTasks", () => {
  const ids = (tasks: Task[]) => tasks.map((each) => each.id);

  it("keeps one course's tasks, or those with none", () => {
    expect(ids(filterTasks(TASKS, { course: "ds", show: "all", done: false }))).toEqual(["ds-quiz", "ds-read"]);
    expect(ids(filterTasks(TASKS, { course: "none", show: "all", done: false }))).toEqual(["chores"]);
  });

  it("keeps deadlines or to-dos", () => {
    expect(ids(filterTasks(TASKS, { course: null, show: "deadlines", done: false }))).toEqual(["ds-quiz"]);
    expect(ids(filterTasks(TASKS, { course: null, show: "todos", done: false }))).toEqual(["ds-read", "chores"]);
  });
});

describe("taskFiltersQuery", () => {
  it("writes only the filters that are set", () => {
    expect(taskFiltersQuery({ course: null, show: "all", done: false })).toBe("");
    expect(taskFiltersQuery({ course: "ds", show: "todos", done: true })).toBe("course=ds&show=todos&done=1");
  });
});
