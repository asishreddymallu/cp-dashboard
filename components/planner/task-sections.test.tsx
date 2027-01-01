import { describe, expect, test, vi } from "vitest";
import type { Task } from "@/lib/planner/model";
import { plannerRound } from "@/test/fixtures/planner-contest";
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
  examPart: null,
  room: null,
  syllabus: null,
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

describe("TaskSectionList with Codeforces rounds", () => {
  const decide = async () => ({ ok: true as const, id: "x" });

  test("puts a round among the tasks by its start, with its own row", () => {
    const html = renderHtml(
      <TaskSectionList
        tasks={TASKS}
        courses={[]}
        now={NOW}
        showDone={false}
        editBase="/tasks?"
        setStatus={setStatus}
        contests={{ list: [plannerRound("1001", "2027-01-01T20:05:00"), plannerRound("1002", "2027-01-10T20:05:00")], decide }}
      />,
    );
    const text = textOf(html);

    expect(text).toMatch(/Today2.*Codeforces Round 1001 \(Div\. 2\).*tonight/);
    expect(text).toMatch(/Later1.*Codeforces Round 1002/);
    expect(html).toContain('aria-label="Skip Codeforces Round 1001 (Div. 2)"');
  });

  test("shows rounds alone when there are no tasks", () => {
    const text = textOf(
      renderHtml(
        <TaskSectionList
          tasks={[]}
          courses={[]}
          now={NOW}
          showDone={false}
          editBase="/tasks?"
          setStatus={setStatus}
          contests={{ list: [plannerRound("1001", "2027-01-02T20:05:00")], decide }}
        />,
      ),
    );

    expect(text).toContain("This week1");
    expect(text).not.toContain("Nothing to do");
  });
});
