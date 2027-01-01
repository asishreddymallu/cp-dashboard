import { describe, expect, test, vi } from "vitest";
import { examBoard } from "@/lib/planner/exams";
import type { Course, Task } from "@/lib/planner/model";
import { renderHtml, textOf } from "@/test/render";
import { ExamBoardView } from "./exam-board";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const NOW = Date.parse("2027-02-20T12:00:00+05:30");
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
const exam = (id: string, due: string, fields: Partial<Task> = {}): Task => ({
  id,
  courseId: "prob",
  kind: "exam",
  title: id,
  dueAt: Date.parse(`${due}+05:30`),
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

const render = (tasks: Task[]) => renderHtml(<ExamBoardView board={examBoard(tasks, [PROB], NOW)} courses={[PROB]} now={NOW} />);

describe("ExamBoardView", () => {
  test("leads with the next exam and its countdown, then the course's exams with theirs", () => {
    const html = render([
      exam("Midsem", "2027-02-24T09:00:00", { examPart: "midsem", room: "LHC 1", estimateMinutes: 180, syllabus: "Chapters 1 to 4" }),
      exam("Quiz 1", "2027-02-01T14:00:00", { kind: "quiz" }),
    ]);
    const text = textOf(html);

    expect(html).toContain('aria-label="Next quiz or exam"');
    expect(text).toContain("Next · ProbMidsemMid-sem · Wed 24 Feb, 09:00 · LHC 1 · 3 hStarts in3 d 21 h");
    expect(text).toContain("ProbProbability1 ahead");
    expect(text).toContain("SyllabusChapters 1 to 4");
    expect(text).toMatch(/Quiz 1Quiz · Mon 1 Feb, 14:00Edit/);
    expect(html).toContain('href="/tasks?edit=Midsem"');
  });

  test("says when an exam is under way, and counts down to its end", () => {
    const text = textOf(render([exam("Midsem", "2027-02-20T11:30:00", { examPart: "midsem", estimateMinutes: 120 })]));

    expect(text).toContain("Under way · Prob");
    expect(text).toContain("Ends in01:30:00");
  });

  test("with no quizzes or exams, says how to add one", () => {
    expect(textOf(render([]))).toContain("No quizzes or exams yet. Add one with quick add, like “Prob midsem 24 feb 9am”.");
  });
});
