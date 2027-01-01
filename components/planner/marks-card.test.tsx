import { describe, expect, test, vi } from "vitest";
import type { Mark } from "@/lib/planner/marks";
import type { Course, Task } from "@/lib/planner/model";
import { renderHtml, textOf } from "@/test/render";
import { markLine } from "./mark-editor";
import { MarksCard } from "./marks-card";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const reply = async () => ({ ok: true as const, id: "x" });
const PROB: Course = {
  id: "prob",
  code: "AI1110",
  name: "Probability",
  shortName: "Prob",
  credits: 3,
  professor: null,
  colour: "teal",
  slot: null,
  segmentFrom: null,
  segmentTo: null,
  room: null,
  archivedAt: null,
};
const mark = (id: string, fields: Partial<Mark>): Mark => ({ id, courseId: "prob", taskId: null, title: id, score: null, maxScore: 10, weight: null, ...fields });
const quiz = (id: string): Task => ({
  id,
  courseId: "prob",
  kind: "quiz",
  title: id,
  dueAt: Date.parse("2027-02-01T09:00:00+05:30"),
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
});

describe("MarksCard", () => {
  test("shows the running total, each mark in words, and the quizzes not marked yet", () => {
    const html = renderHtml(
      <MarksCard
        course={PROB}
        marks={[mark("m1", { taskId: "Quiz 1", title: "Quiz 1", score: 8, weight: 10 }), mark("Attendance", { weight: 5 })]}
        exams={[quiz("Quiz 1"), quiz("Quiz 2")]}
        save={reply}
        remove={reply}
      />,
    );
    const text = textOf(html);

    expect(text).toContain("ProbProbability80% so far");
    expect(text).toContain("8 of 10 so far (80%) · 90% still to come");
    expect(text).toContain("Quiz 18 / 10 · weight 10% · counts 8%Edit");
    expect(text).toContain("Quiz 2Not marked yetAdd mark");
    expect(text).toContain("AttendanceNot marked yet · out of 10 · weight 5%Edit");
    expect(html).toContain('aria-label="Add a mark in Prob"');
  });

  test("warns in words when the weights pass 100%", () => {
    const text = textOf(renderHtml(<MarksCard course={PROB} marks={[mark("a", { weight: 70 }), mark("b", { weight: 40 })]} exams={[]} save={reply} remove={reply} />));

    expect(text).toContain("The weights add up to 110%: check them.");
  });
});

describe("markLine", () => {
  test("says a mark in words", () => {
    expect(markLine(mark("m", { score: 24.5, maxScore: 30, weight: 30 }))).toBe("24.5 / 30 · weight 30% · counts 24.5%");
    expect(markLine(mark("m", { score: 7, maxScore: 10 }))).toBe("7 / 10 · no weight yet");
    expect(markLine(null)).toBe("Not marked yet");
  });
});
