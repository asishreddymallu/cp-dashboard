import { describe, expect, test, vi } from "vitest";
import type { Task } from "@/lib/planner/model";
import { renderHtml, textOf } from "@/test/render";
import { TaskSectionList } from "./task-sections";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const NOW = Date.parse("2027-01-01T15:00:00+05:30");
const setStatus = async () => ({ ok: true as const, id: "x" });

const task = (id: string, fields: Partial<Task>): Task => ({
  id,
  courseId: null,
  kind: "task",
  title: id,
  dueAt: null,
  dueAllDay: false,
  estimateMinutes: null,
  status: "todo",
  doneAt: null,
  notes: null,
  source: "manual",
  createdAt: 0,
  ...fields,
});

const TASKS = [
  task("late", { dueAt: Date.parse("2026-12-31T10:00:00+05:30") }),
  task("tonight", { dueAt: Date.parse("2027-01-01T22:00:00+05:30") }),
  task("someday", {}),
  task("finished", { status: "done", doneAt: NOW }),
];

const render = (tasks: Task[], showDone = false) =>
  renderHtml(
    <TaskSectionList tasks={tasks} courses={[]} now={NOW} showDone={showDone} editBase="/tasks?" setStatus={setStatus} />,
  );

describe("TaskSectionList", () => {
  test("shows each section that has tasks, with its count, in order", () => {
    const text = textOf(render(TASKS));

    expect(text).toMatch(/Overdue1.*late.*Today1.*tonight.*No date1.*someday/);
    expect(text).not.toContain("This week");
    expect(text).not.toContain("finished");
  });

  test("shows done tasks only when asked", () => {
    expect(textOf(render(TASKS, true))).toMatch(/Done1.*finished/);
  });

  test("says how to add something when there's nothing to do", () => {
    expect(textOf(render([]))).toContain("Nothing to do. Press Q or Add to put something here.");
  });
});
