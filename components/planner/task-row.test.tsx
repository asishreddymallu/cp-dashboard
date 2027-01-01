import { describe, expect, test, vi } from "vitest";
import type { Course, Task } from "@/lib/planner/model";
import { renderHtml, textOf } from "@/test/render";
import { TaskRow } from "./task-row";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const NOW = Date.parse("2027-01-01T15:00:00+05:30");
const setStatus = async () => ({ ok: true as const, id: "t1" });
const DS: Course = {
  id: "ds",
  code: "CS2233",
  name: "Data Structures",
  shortName: "DS",
  credits: null,
  professor: null,
  colour: "blue",
  slot: null,
  segmentFrom: null,
  segmentTo: null,
  room: null,
  archivedAt: null,
};
const TASK: Task = {
  id: "t1",
  courseId: "ds",
  kind: "assignment",
  title: "Assignment 3",
  dueAt: Date.parse("2027-01-08T23:59:00+05:30"),
  dueAllDay: false,
  estimateMinutes: 120,
  status: "doing",
  doneAt: null,
  notes: null,
  source: "quick_add",
  createdAt: 0,
  examPart: null,
  room: null,
  syllabus: null,
};

const render = (task: Task, course: Course | null = DS) =>
  renderHtml(<TaskRow task={task} course={course} now={NOW} editHref="/tasks?edit=t1" setStatus={setStatus} />);

describe("TaskRow", () => {
  test("shows the course, the title, then kind, due time, estimate and status", () => {
    const text = textOf(render(TASK));

    expect(text).toContain("DSAssignment 3");
    expect(text).toContain("Assignment · Fri 8 Jan, 23:59 · 2 h · Doing");
  });

  test("names an exam's part and its room", () => {
    const exam = { ...TASK, kind: "exam" as const, title: "Midsem", examPart: "midsem" as const, room: "LHC 1", estimateMinutes: 120, status: "todo" as const };

    expect(textOf(render(exam))).toContain("Mid-sem · Fri 8 Jan, 23:59 · LHC 1 · 2 h");
  });

  test("says a task came from Classroom, at the end of its line", () => {
    expect(textOf(render({ ...TASK, source: "classroom" }))).toContain("Assignment · Fri 8 Jan, 23:59 · 2 h · Doing · From Classroom");
  });

  test("says Overdue in words, with an icon, not only in red", () => {
    const html = render({ ...TASK, dueAt: Date.parse("2026-12-31T23:59:00+05:30"), dueAllDay: true });

    expect(textOf(html)).toContain("Overdue · Yesterday");
    expect(html).toMatch(/<span class="[^"]*text-bad[^"]*"><svg/);
  });

  test("a to-do without a course or date shows just what it has", () => {
    const text = textOf(render({ ...TASK, courseId: null, kind: "task", dueAt: null, estimateMinutes: null, status: "todo" }, null));

    expect(text).toContain("Assignment 3");
    expect(text).toContain("To-do");
    expect(text).not.toContain("·");
  });

  test("its checkbox and Edit name the task for screen readers", () => {
    const html = render(TASK);

    expect(html).toMatch(/<input[^>]*type="checkbox"[^>]*aria-label="Done: Assignment 3"/);
    expect(html.match(/<a[^>]*aria-label="Edit Assignment 3"[^>]*>/)?.[0]).toContain('href="/tasks?edit=t1"');
  });

  test("a done task is ticked and struck through", () => {
    const html = render({ ...TASK, status: "done", doneAt: NOW });

    expect(html.match(/<input[^>]*type="checkbox"[^>]*>/)?.[0]).toContain('checked=""');
    expect(html).toContain("line-through");
  });
});
