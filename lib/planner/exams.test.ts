import { describe, expect, test } from "vitest";
import { examBoard } from "./exams";
import type { Course, Task } from "./model";

const NOW = Date.parse("2027-02-20T12:00:00+05:30");
const at = (iso: string) => Date.parse(`${iso}+05:30`);

const course = (id: string, code: string): Course => ({
  id,
  code,
  name: code,
  shortName: id.toUpperCase(),
  credits: 3,
  professor: null,
  colour: "blue",
  slot: null,
  segmentFrom: null,
  segmentTo: null,
  room: null,
  archivedAt: null,
});
const exam = (id: string, courseId: string, due: string, fields: Partial<Task> = {}): Task => ({
  id,
  courseId,
  kind: "exam",
  title: id,
  dueAt: at(due),
  dueAllDay: false,
  estimateMinutes: null,
  status: "todo",
  doneAt: null,
  notes: null,
  source: "quick_add",
  createdAt: 0,
  examPart: null,
  room: null,
  syllabus: null,
  ...fields,
});

const COURSES = [course("prob", "AI1110"), course("ds", "CS2233"), course("ca", "CS2323")];

describe("examBoard", () => {
  test("the next quiz or exam, then each course soonest first, its upcoming and past ones", () => {
    const board = examBoard(
      [
        exam("ds-mid", "ds", "2027-02-26T09:00:00", { examPart: "midsem" }),
        exam("prob-quiz", "prob", "2027-02-22T14:00:00", { kind: "quiz" }),
        exam("prob-mid", "prob", "2027-02-24T09:00:00", { examPart: "midsem" }),
        exam("prob-quiz-1", "prob", "2027-02-01T14:00:00", { kind: "quiz" }),
        exam("ca-old", "ca", "2027-01-20T09:00:00"),
      ],
      COURSES,
      NOW,
    );

    expect(board.next?.id).toBe("prob-quiz");
    expect(board.courses.map((each) => [each.course?.id, each.upcoming.map((task) => task.id), each.past.map((task) => task.id)])).toEqual([
      ["prob", ["prob-quiz", "prob-mid"], ["prob-quiz-1"]],
      ["ds", ["ds-mid"], []],
      ["ca", [], ["ca-old"]],
    ]);
  });

  test("an exam under way stays upcoming until its length (or an hour) has passed, and is next", () => {
    const board = examBoard(
      [exam("now", "prob", "2027-02-20T11:30:00", { estimateMinutes: 120 }), exam("done-hour", "ds", "2027-02-20T10:30:00")],
      COURSES,
      NOW,
    );

    expect(board.next?.id).toBe("now");
    expect(board.courses.find((each) => each.course?.id === "ds")?.past.map((task) => task.id)).toEqual(["done-hour"]);
  });

  test("leaves out everything that isn't a quiz or an exam, and has no next when nothing's ahead", () => {
    const board = examBoard([exam("a1", "prob", "2027-02-22T23:59:00", { kind: "assignment" })], COURSES, NOW);

    expect(board).toEqual({ next: null, courses: [] });
  });
});
