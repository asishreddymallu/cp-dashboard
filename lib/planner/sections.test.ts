import { describe, expect, test } from "vitest";
import type { Task } from "./model";
import { dueSoon, isOverdue, sectionTasks } from "./sections";

const NOW = Date.parse("2027-01-01T15:00:00+05:30"); // Friday
const at = (iso: string) => Date.parse(`${iso}+05:30`);

function task(id: string, fields: Partial<Task> = {}): Task {
  return {
    id,
    courseId: "ds",
    kind: "assignment",
    title: id,
    dueAt: null,
    dueAllDay: false,
    estimateMinutes: null,
    status: "todo",
    doneAt: null,
    notes: null,
    source: "manual",
    createdAt: at("2026-12-20T10:00:00"),
    ...fields,
  };
}

const TASKS: Task[] = [
  task("later", { kind: "project", dueAt: at("2027-01-04T23:59:00"), dueAllDay: true }),
  task("week", { kind: "lab", dueAt: at("2027-01-03T17:00:00") }),
  task("tonight", { dueAt: at("2027-01-01T23:59:00") }),
  task("this-morning", { kind: "task", courseId: null, dueAt: at("2027-01-01T10:00:00") }),
  task("yesterday", { dueAt: at("2026-12-31T23:59:00"), dueAllDay: true }),
  task("quiz-gone", { kind: "quiz", dueAt: at("2027-01-01T09:00:00") }),
  task("exam-tue", { kind: "exam", dueAt: at("2027-01-05T09:30:00") }),
  task("far", { dueAt: at("2027-01-20T23:59:00") }),
  task("loose", { kind: "task", courseId: null }),
  task("busy", { kind: "task", courseId: null, status: "doing" }),
  task("handed-in", { dueAt: at("2026-12-30T23:59:00"), status: "done", doneAt: at("2026-12-30T20:00:00") }),
];

const ids = (tasks: readonly Task[]) => tasks.map((each) => each.id);

describe("sectionTasks", () => {
  const sections = sectionTasks(TASKS, NOW);

  test("overdue: open work whose due time has passed, oldest first", () => {
    expect(ids(sections.overdue)).toEqual(["yesterday", "this-morning"]);
  });

  test("today, this week (to Sunday) and later, by due time", () => {
    expect(ids(sections.today)).toEqual(["tonight"]);
    expect(ids(sections.thisWeek)).toEqual(["week"]);
    expect(ids(sections.later)).toEqual(["later", "exam-tue", "far"]);
  });

  test("no date: what you're doing comes first", () => {
    expect(ids(sections.noDate)).toEqual(["busy", "loose"]);
  });

  test("done holds finished work and quizzes or exams whose time has passed, newest first", () => {
    expect(ids(sections.done)).toEqual(["quiz-gone", "handed-in"]);
  });
});

describe("isOverdue", () => {
  test("a quiz or exam whose time has passed happened: it's never overdue", () => {
    expect(isOverdue(task("q", { kind: "quiz", dueAt: at("2027-01-01T09:00:00") }), NOW)).toBe(false);
    expect(isOverdue(task("a", { dueAt: at("2027-01-01T09:00:00") }), NOW)).toBe(true);
  });
});

describe("dueSoon", () => {
  test("overdue first, then the next 7 days; nothing done, past or undated", () => {
    expect(ids(dueSoon(TASKS, NOW))).toEqual(["yesterday", "this-morning", "tonight", "week", "later", "exam-tue"]);
  });
});
