import { describe, expect, test } from "vitest";
import { courseTotal, markInputFrom, markRows, totalLine, totalMeta, type Mark } from "./marks";
import type { Task } from "./model";

const mark = (id: string, fields: Partial<Mark> = {}): Mark => ({
  id,
  courseId: "prob",
  taskId: null,
  title: id,
  score: null,
  maxScore: 10,
  weight: null,
  ...fields,
});
const exam = (id: string, fields: Partial<Task> = {}): Task => ({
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
  ...fields,
});

describe("courseTotal: the running total", () => {
  test("adds each marked assessment's share of its weight", () => {
    const total = courseTotal([
      mark("Quiz 1", { score: 8, maxScore: 10, weight: 10 }),
      mark("Midsem", { score: 24.5, maxScore: 30, weight: 30 }),
      mark("Endsem", { weight: 50 }),
      mark("Bonus", { score: 2, maxScore: 2 }),
    ]);

    expect(total).toEqual({ earned: 32.5, weighed: 40, planned: 90, percent: 81.25, toCome: 60, overweight: false, scored: 3 });
  });

  test("says so when the weights pass 100%", () => {
    expect(courseTotal([mark("a", { weight: 60 }), mark("b", { weight: 50 })]).overweight).toBe(true);
  });

  test("has no percentage before anything weighed is marked", () => {
    expect(courseTotal([mark("a", { weight: 20 })])).toMatchObject({ earned: 0, weighed: 0, percent: null, toCome: 100 });
  });
});

describe("totalLine", () => {
  test("says the total so far, in words", () => {
    expect(totalLine(courseTotal([mark("Midsem", { score: 24.5, maxScore: 30, weight: 30 }), mark("Quiz", { score: 8, weight: 10 })]))).toBe(
      "32.5 of 40 so far (81.3%) · 60% still to come",
    );
    expect(totalLine(courseTotal([]))).toBe("Nothing marked yet");
    expect(totalLine(courseTotal([mark("Quiz 1", { score: 8 })]))).toBe("Give the marked ones a weight to see the total");
    expect(totalLine(courseTotal([mark("a", { score: 5, weight: 100 })]))).toBe("50 of 100 (50%)");
  });
});

describe("totalMeta", () => {
  test("says what the card's header shows, scored marks without weights apart from none at all", () => {
    expect(totalMeta(courseTotal([mark("Midsem", { score: 24.5, maxScore: 30, weight: 30 })]))).toBe("81.7% so far");
    expect(totalMeta(courseTotal([mark("Quiz 1", { score: 8 })]))).toBe("No weights yet");
    expect(totalMeta(courseTotal([mark("Endsem", { weight: 50 })]))).toBe("Nothing marked yet");
  });
});

describe("markRows: a course's marks, and its quizzes and exams not marked yet", () => {
  test("puts each mark with its quiz or exam, and lists the ones without a mark as not marked, by date", () => {
    const rows = markRows(
      [mark("m1", { taskId: "quiz-1", title: "Quiz 1", score: 8 }), mark("m2", { title: "Attendance", weight: 5 })],
      [exam("quiz-1"), exam("quiz-2", { dueAt: Date.parse("2027-02-10T09:00:00+05:30") }), exam("midsem", { kind: "exam", dueAt: Date.parse("2027-02-24T09:00:00+05:30") })],
    );

    expect(rows.map((row) => [row.title, row.mark?.id ?? null, row.taskId])).toEqual([
      ["Quiz 1", "m1", "quiz-1"],
      ["quiz-2", null, "quiz-2"],
      ["midsem", null, "midsem"],
      ["Attendance", "m2", null],
    ]);
  });
});

describe("markInputFrom: the mark form, read forgivingly", () => {
  const base = { id: null, courseId: "c", taskId: null, title: " Midsem ", score: "24.5", maxScore: "30", weight: "30%" };

  test("reads numbers with a comma or a per cent sign, and empty as none", () => {
    expect(markInputFrom(base)).toEqual({
      ok: true,
      input: { id: null, courseId: "c", taskId: null, title: "Midsem", score: 24.5, maxScore: 30, weight: 30 },
    });
    expect(markInputFrom({ ...base, score: "24,5", weight: "" })).toMatchObject({ input: { score: 24.5, weight: null } });
    expect(markInputFrom({ ...base, score: "" })).toMatchObject({ input: { score: null } });
  });

  test("takes \"24.5/30\" in the score as the score and out of", () => {
    expect(markInputFrom({ ...base, score: "24.5 / 30", maxScore: "" })).toMatchObject({ input: { score: 24.5, maxScore: 30 } });
  });

  test("says what's wrong when it can't read it", () => {
    expect(markInputFrom({ ...base, maxScore: "" })).toEqual({ ok: false, error: "Give what it's out of, like 30." });
    expect(markInputFrom({ ...base, score: "lots" })).toEqual({ ok: false, error: "Write the score as a number, like 24.5." });
    expect(markInputFrom({ ...base, weight: "half" })).toEqual({ ok: false, error: "Write the weight as a per cent, like 30." });
  });
});
