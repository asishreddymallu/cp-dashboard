import { describe, expect, it } from "vitest";
import type { Task } from "./model";
import { filterTasks, parseTaskFilters, showsContests, taskFiltersQuery } from "./task-filters";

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
  examPart: null,
  room: null,
  syllabus: null,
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

  it("keeps no task when only contests show", () => {
    expect(filterTasks(TASKS, { course: null, show: "contests", done: false })).toEqual([]);
  });
});

describe("showsContests", () => {
  it("shows rounds with everything or contests only, and never with a course picked", () => {
    expect(showsContests({ course: null, show: "all", done: false })).toBe(true);
    expect(showsContests({ course: null, show: "contests", done: true })).toBe(true);
    expect(showsContests({ course: null, show: "deadlines", done: false })).toBe(false);
    expect(showsContests({ course: null, show: "todos", done: false })).toBe(false);
    expect(showsContests({ course: "ds", show: "all", done: false })).toBe(false);
    expect(showsContests({ course: "none", show: "contests", done: false })).toBe(false);
  });

  it("reads show=contests from the address", () => {
    expect(parseTaskFilters({ show: "contests" }).show).toBe("contests");
  });
});

describe("taskFiltersQuery", () => {
  it("writes only the filters that are set", () => {
    expect(taskFiltersQuery({ course: null, show: "all", done: false })).toBe("");
    expect(taskFiltersQuery({ course: "ds", show: "todos", done: true })).toBe("course=ds&show=todos&done=1");
  });
});
