import { describe, expect, test } from "vitest";
import type { PlannerContest } from "./contests";
import type { Task } from "./model";
import { dueSoon, dueSoonItems, isOverdue, sectionItems, sectionTasks, type PlannerItem } from "./sections";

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
    examPart: null,
    room: null,
    syllabus: null,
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

describe("sectionItems and dueSoonItems: Codeforces rounds beside the tasks", () => {
  const contest = (id: string, start: string, fields: Partial<PlannerContest> = {}): PlannerContest => ({
    contestId: id,
    name: `Round ${id}`,
    startAt: at(start),
    durationS: 7200,
    endAt: at(start) + 2 * 60 * 60_000,
    registered: null,
    roundType: "div2",
    decision: "auto",
    decidedAt: null,
    inPlanner: true,
    reason: "Div. 2 rounds are in by default",
    ...fields,
  });
  const CONTESTS = [
    contest("running", "2027-01-01T14:05:00"),
    contest("tonight", "2027-01-01T20:05:00"),
    contest("sunday", "2027-01-03T17:35:00"),
    contest("next-week", "2027-01-06T20:05:00"),
    contest("over", "2027-01-01T09:00:00"),
    contest("skipped", "2027-01-02T20:05:00", { inPlanner: false, decision: "skip", reason: "Skipped by you" }),
  ];
  const keys = (items: readonly PlannerItem[]) => items.map((item) => (item.type === "task" ? item.task.id : `cf:${item.contest.contestId}`));

  test("a running round is today's; the others go by their start, in time order with the tasks", () => {
    const sections = sectionItems(TASKS, CONTESTS, NOW);

    expect(keys(sections.today)).toEqual(["cf:running", "cf:tonight", "tonight"]);
    expect(keys(sections.thisWeek)).toEqual(["week", "cf:sunday"]);
    expect(keys(sections.later)).toEqual(["later", "exam-tue", "cf:next-week", "far"]);
    expect(keys(sections.overdue)).toEqual(["yesterday", "this-morning"]);
    expect(keys(sections.noDate)).toEqual(["busy", "loose"]);
  });

  test("rounds that are over or out of the Planner never show, and never count as done", () => {
    const sections = sectionItems(TASKS, CONTESTS, NOW);
    const all = Object.values(sections).flatMap(keys);

    expect(all).not.toContain("cf:over");
    expect(all).not.toContain("cf:skipped");
    expect(keys(sections.done)).toEqual(["quiz-gone", "handed-in"]);
  });

  test("Due soon: rounds within 7 days join the tasks in time order, overdue first", () => {
    expect(keys(dueSoonItems(dueSoon(TASKS, NOW), CONTESTS, NOW))).toEqual([
      "yesterday",
      "this-morning",
      "cf:running",
      "cf:tonight",
      "tonight",
      "week",
      "cf:sunday",
      "later",
      "exam-tue",
      "cf:next-week",
    ]);
  });
});
