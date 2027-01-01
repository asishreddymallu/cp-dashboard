import { describe, expect, it } from "vitest";
import type { Task } from "./model";
import {
  EMPTY_TASK_VALUES,
  estimateMinutesFrom,
  missingIn,
  taskInputFrom,
  valuesFromDraft,
  valuesFromTask,
  type TaskFormValues,
} from "./task-form";

const TASK: Task = {
  id: "t1",
  courseId: "ds",
  kind: "assignment",
  title: "Assignment 3",
  dueAt: Date.parse("2027-01-08T23:59:00+05:30"),
  dueAllDay: false,
  estimateMinutes: 90,
  status: "doing",
  doneAt: null,
  notes: "Chapter 4",
  source: "quick_add",
  createdAt: 0,
  examPart: null,
  room: null,
  syllabus: null,
};

describe("valuesFromTask and valuesFromDraft", () => {
  it("shows a task's due time as India-time day and time, and its estimate in words", () => {
    expect(valuesFromTask(TASK)).toEqual({
      courseId: "ds",
      kind: "assignment",
      title: "Assignment 3",
      day: "2027-01-08",
      time: "23:59",
      estimate: "1 h 30 min",
      status: "doing",
      notes: "Chapter 4",
      examPart: "",
      room: "",
      syllabus: "",
    });
  });

  it("shows an exam's part, room and syllabus", () => {
    const exam = { ...TASK, kind: "exam" as const, title: "Midsem", examPart: "midsem" as const, room: "LHC 1", syllabus: "Chapters 1 to 4" };

    expect(valuesFromTask(exam)).toMatchObject({ examPart: "midsem", room: "LHC 1", syllabus: "Chapters 1 to 4" });
  });

  it("reads an exam's part from a draft's title: quick add's \"Prob midsem\" is the mid-sem", () => {
    const draft = { courseId: "prob", unknownCourse: null, kind: "exam" as const, title: "Midsem", due: null, estimateMinutes: null };

    expect(valuesFromDraft(draft).examPart).toBe("midsem");
    expect(valuesFromDraft({ ...draft, kind: "quiz" }).examPart).toBe("");
  });

  it("leaves the time empty for a whole day, and empties what a draft hasn't got", () => {
    const values = valuesFromDraft({
      courseId: null,
      unknownCourse: null,
      kind: "task",
      title: "Read",
      due: { at: Date.parse("2027-01-12T23:59:00+05:30"), allDay: true },
      estimateMinutes: null,
    });

    expect(values).toEqual({ ...EMPTY_TASK_VALUES, title: "Read", day: "2027-01-12" });
  });
});

describe("estimateMinutesFrom", () => {
  it.each([
    ["", null],
    ["2h", 120],
    ["1 h 30 min", 90],
    [" 45 min ", 45],
    ["90", 90],
  ])("reads %j as %j", (text, minutes) => {
    expect(estimateMinutesFrom(text)).toBe(minutes);
  });

  it.each([["two hours"], ["2h then 1h"], ["0"], ["99999"]])("can't read %j", (text) => {
    expect(estimateMinutesFrom(text)).toBeUndefined();
  });
});

describe("taskInputFrom", () => {
  const values: TaskFormValues = { ...valuesFromTask(TASK), estimate: "2h", notes: "  " };

  it("makes saveTask's input: a due day and time, minutes, and empty fields as none", () => {
    expect(taskInputFrom(values, "t1", "manual")).toEqual({
      ok: true,
      input: {
        id: "t1",
        courseId: "ds",
        kind: "assignment",
        title: "Assignment 3",
        due: { day: "2027-01-08", time: "23:59" },
        estimateMinutes: 120,
        status: "doing",
        notes: null,
        source: "manual",
        examPart: null,
        room: null,
        syllabus: null,
      },
    });
  });

  it("sends an exam's part, room and syllabus, trimmed, and drops them from a kind that has none", () => {
    const exam: TaskFormValues = { ...values, kind: "exam", examPart: "endsem", room: " LHC 1 ", syllabus: " All of it " };

    expect(taskInputFrom(exam, "t1", "manual")).toMatchObject({ input: { examPart: "endsem", room: "LHC 1", syllabus: "All of it" } });
    expect(taskInputFrom({ ...exam, kind: "quiz" }, "t1", "manual")).toMatchObject({ input: { examPart: null, room: "LHC 1" } });
    expect(taskInputFrom({ ...exam, kind: "assignment" }, "t1", "manual")).toMatchObject({ input: { examPart: null, room: null, syllabus: null } });
  });

  it("makes a due date with no time the whole day, and no date no due", () => {
    expect(taskInputFrom({ ...values, time: "" }, null, "manual")).toMatchObject({
      input: { due: { day: "2027-01-08", time: null } },
    });
    expect(taskInputFrom({ ...values, day: "", time: "" }, null, "manual")).toMatchObject({ input: { due: null } });
  });

  it("says why it can't: an unreadable estimate, or a time without a date", () => {
    expect(taskInputFrom({ ...values, estimate: "ages" }, null, "manual")).toEqual({
      ok: false,
      error: "Write an estimate like 2h, 1h 30m or 45 min.",
    });
    expect(taskInputFrom({ ...values, day: "" }, null, "manual")).toEqual({
      ok: false,
      error: "Give the due date too, or clear the time.",
    });
  });
});

describe("missingIn", () => {
  it("a deadline needs a course and a date; anything needs a title", () => {
    expect(missingIn({ ...EMPTY_TASK_VALUES, kind: "quiz" })).toEqual(["title", "course", "due"]);
    expect(missingIn({ ...EMPTY_TASK_VALUES, title: "Read" })).toEqual([]);
  });
});
