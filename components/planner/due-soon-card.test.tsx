import { describe, expect, test, vi } from "vitest";
import type { Task } from "@/lib/planner/model";
import { plannerRound } from "@/test/fixtures/planner-contest";
import { renderHtml, textOf } from "@/test/render";
import { DueSoonCard } from "./due-soon-card";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const NOW = Date.parse("2027-01-01T15:00:00+05:30");
const setStatus = async () => ({ ok: true as const, id: "x" });

const task = (id: string, dueIso: string): Task => ({
  id,
  courseId: null,
  kind: "task",
  title: id,
  dueAt: Date.parse(`${dueIso}+05:30`),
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

const render = (tasks: Task[]) =>
  renderHtml(<DueSoonCard load={{ ok: true, tasks }} courses={[]} now={NOW} setStatus={setStatus} />);

describe("DueSoonCard", () => {
  test("lists what it's given in order, says how many are overdue, and links to Tasks", () => {
    const html = render([task("late", "2026-12-31T10:00:00"), task("tonight", "2027-01-01T22:00:00")]);

    expect(textOf(html)).toMatch(/Due soon1 overdue · next 7 days.*late.*tonight/);
    expect(html.match(/<a[^>]*>All tasks<\/a>/)?.[0]).toContain('href="/tasks"');
    expect(html.match(/<a[^>]*aria-label="Edit late"[^>]*>/)?.[0]).toContain('href="/tasks?edit=late"');
  });

  test("shows 7 at most, and says how many more are on Tasks", () => {
    const tasks = Array.from({ length: 10 }, (_, index) => task(`t${index}`, `2027-01-0${(index % 7) + 2}T09:00:00`));

    const text = textOf(render(tasks));

    expect(text).toContain("t6");
    expect(text).not.toContain("t7");
    expect(text).toContain("3 more on Tasks");
  });

  test("with nothing due, says so and offers Add", () => {
    const html = render([]);

    expect(textOf(html)).toContain("Nothing due in the next 7 days.");
    expect(html).toContain('aria-keyshortcuts="q"');
  });

  test("says why when the tasks couldn't be read", () => {
    const html = renderHtml(
      <DueSoonCard load={{ ok: false, error: "timeout" }} courses={[]} now={NOW} setStatus={setStatus} />,
    );

    expect(textOf(html)).toContain("Couldn't read your tasks: timeout");
  });
});

describe("DueSoonCard with Codeforces rounds", () => {
  test("lists rounds starting within 7 days among the tasks, and not later ones", () => {
    const decide = async () => ({ ok: true as const, id: "x" });
    const text = textOf(
      renderHtml(
        <DueSoonCard
          load={{ ok: true, tasks: [task("tonight", "2027-01-01T22:00:00")] }}
          courses={[]}
          now={NOW}
          setStatus={setStatus}
          contests={{ list: [plannerRound("1001", "2027-01-01T20:05:00"), plannerRound("1009", "2027-01-20T20:05:00")], decide }}
        />,
      ),
    );

    expect(text).toMatch(/Codeforces Round 1001 \(Div\. 2\).*tonight/);
    expect(text).not.toContain("Round 1009");
  });
});
