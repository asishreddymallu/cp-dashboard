import type { Task } from "./model";

/*
 * Marks (docs/PLANNER.md, Exams and grades): a score out of a maximum and a
 * weight (per cent of the course), per assessment, with a running total per
 * course. An assessment can be one of the course's quizzes or exams, or
 * anything else that counts.
 */

export interface Mark {
  id: string;
  courseId: string;
  /** The quiz or exam it scores, when there is one. */
  taskId: string | null;
  title: string;
  /** Null until it's marked. */
  score: number | null;
  maxScore: number;
  /** Per cent of the course's total; null until you know it. */
  weight: number | null;
}

export interface CourseTotal {
  /** Per cent of the course earned so far: each marked assessment's share of its weight. */
  earned: number;
  /** The weight marked so far. */
  weighed: number;
  /** Every weight given, marked or not. */
  planned: number;
  /** earned of weighed, as a per cent; null before anything weighed is marked. */
  percent: number | null;
  /** The weight not marked yet, of 100. */
  toCome: number;
  /** The weights given add up to more than 100. */
  overweight: boolean;
  /** Marks with a score, weighted or not. */
  scored: number;
}

const counts = (mark: Mark): mark is Mark & { score: number; weight: number } => mark.score !== null && mark.weight !== null;

/** A course's running total from its marks. */
export function courseTotal(marks: readonly Mark[]): CourseTotal {
  const marked = marks.filter(counts);
  const earned = marked.reduce((sum, mark) => sum + (mark.score / mark.maxScore) * mark.weight, 0);
  const weighed = marked.reduce((sum, mark) => sum + mark.weight, 0);
  const planned = marks.reduce((sum, mark) => sum + (mark.weight ?? 0), 0);
  return {
    earned,
    weighed,
    planned,
    percent: weighed > 0 ? (earned / weighed) * 100 : null,
    toCome: Math.max(0, 100 - weighed),
    overweight: planned > 100,
    scored: marks.filter((mark) => mark.score !== null).length,
  };
}

/** A number to one decimal place at most: 32.5, 40. */
export function oneDecimal(value: number): string {
  return String(Math.round(value * 10) / 10);
}

/** What the card's header says: "81.3% so far", "No weights yet" or "Nothing marked yet". */
export function totalMeta(total: CourseTotal): string {
  if (total.percent !== null) return `${oneDecimal(total.percent)}% so far`;
  return total.scored > 0 ? "No weights yet" : "Nothing marked yet";
}

/**
 * "32.5 of 40 so far (81.3%) · 60% still to come", "50 of 100 (50%)",
 * "Give the marked ones a weight to see the total", or "Nothing marked yet".
 */
export function totalLine(total: CourseTotal): string {
  if (total.percent === null) return total.scored > 0 ? "Give the marked ones a weight to see the total" : "Nothing marked yet";
  const share = `${oneDecimal(total.earned)} of ${oneDecimal(total.weighed)}`;
  const percent = `(${oneDecimal(total.percent)}%)`;
  return total.toCome > 0 ? `${share} so far ${percent} · ${oneDecimal(total.toCome)}% still to come` : `${share} ${percent}`;
}

/** A row of a course's marks: a mark, or one of its quizzes or exams not marked yet. */
export interface MarkRow {
  key: string;
  title: string;
  taskId: string | null;
  mark: Mark | null;
}

/**
 * A course's rows: its quizzes and exams by date, each with its mark or as
 * not marked yet; then its other marks (and any whose quiz or exam is gone),
 * in the order given.
 */
export function markRows(marks: readonly Mark[], exams: readonly Task[]): MarkRow[] {
  const byTask = new Map(marks.filter((mark) => mark.taskId !== null).map((mark) => [mark.taskId, mark]));
  const dated = [...exams].sort((a, b) => (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity));
  const examIds = new Set(dated.map((exam) => exam.id));
  return [
    ...dated.map((exam): MarkRow => {
      const mark = byTask.get(exam.id) ?? null;
      return { key: mark?.id ?? `task-${exam.id}`, title: mark?.title ?? exam.title, taskId: exam.id, mark };
    }),
    ...marks
      .filter((mark) => mark.taskId === null || !examIds.has(mark.taskId))
      .map((mark): MarkRow => ({ key: mark.id, title: mark.title, taskId: mark.taskId, mark })),
  ];
}

/** The mark form as it holds it: text, empty for none. */
export interface MarkFormValues {
  id: string | null;
  courseId: string;
  taskId: string | null;
  title: string;
  score: string;
  maxScore: string;
  weight: string;
}

export type MarkInputResult =
  | {
      ok: true;
      input: { id: string | null; courseId: string; taskId: string | null; title: string; score: number | null; maxScore: number; weight: number | null };
    }
  | { ok: false; error: string };

/** A number as typed: a comma for the decimal point is fine, and so is a trailing %. Empty is null; unreadable is NaN. */
function numberFrom(text: string): number | null {
  const cleaned = text.trim().replace(/%$/, "").trim().replace(",", ".");
  if (cleaned === "") return null;
  return /^\d+(?:\.\d+)?$/.test(cleaned) ? Number(cleaned) : NaN;
}

/** The mark form as saveMark's input, or what's wrong. "24.5/30" in the score gives the score and what it's out of. */
export function markInputFrom(values: MarkFormValues): MarkInputResult {
  const title = values.title.trim();
  if (title === "") return { ok: false, error: "Give it a title." };
  const [scoreText = "", outOfText] = values.score.split("/");
  const score = numberFrom(scoreText);
  const maxScore = numberFrom(outOfText ?? values.maxScore);
  const weight = numberFrom(values.weight);
  if (Number.isNaN(score)) return { ok: false, error: "Write the score as a number, like 24.5." };
  if (maxScore === null || Number.isNaN(maxScore) || maxScore <= 0) return { ok: false, error: "Give what it's out of, like 30." };
  if (Number.isNaN(weight)) return { ok: false, error: "Write the weight as a per cent, like 30." };
  return { ok: true, input: { id: values.id, courseId: values.courseId, taskId: values.taskId, title, score, maxScore, weight } };
}
