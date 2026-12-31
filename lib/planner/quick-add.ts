import { readDates } from "./dates";
import { findEstimate } from "./estimate";
import { bareWord, kindOfWord } from "./kinds";
import { isDeadline, type CourseRef, type TaskKind } from "./model";

/** What a quick-add line or a pasted announcement reads as, before you check and save it. */
export interface Draft {
  courseId: string | null;
  kind: TaskKind;
  title: string;
  due: { at: number; allDay: boolean } | null;
  estimateMinutes: number | null;
}

export type Missing = "title" | "course" | "due";

/** A line longer than this is cut: quick add is for one line. */
export const MAX_LINE = 300;
export const MAX_TITLE = 200;

/** Words a title shouldn't end on once the date after them is out: "assignment 4 due". */
const DANGLING = new Set(["by", "due", "on", "at", "before", "until", "till", "for", "from", "and"]);

/**
 * Reads one line: "DS assignment 3 fri 11:59pm", "CA quiz 2 next tue 9am",
 * "finish portfolio hero 2h". The course is a whole word matching a short
 * name or code, in any case. A kind word makes a deadline only beside a
 * course, so "test the login page" stays a to-do. What's left is the title.
 */
export function parseQuickAdd(line: string, courses: readonly CourseRef[], now: number): Draft {
  const text = line.slice(0, MAX_LINE).trim();
  const estimate = findEstimate(text);
  const withoutEstimate = estimate ? cut(text, estimate.index, estimate.length) : text;
  const [date] = readDates(withoutEstimate, now);
  const rest = date ? cut(withoutEstimate, date.index, date.text.length) : withoutEstimate;

  const words = rest.split(/\s+/).filter(Boolean);
  const courseAt = words.findIndex((word) => courseNamed(word, courses) !== null);
  const course = courseAt >= 0 ? courseNamed(words[courseAt] ?? "", courses) : null;
  const titleWords = words.filter((_, index) => index !== courseAt);
  const keyword = titleWords.map(kindOfWord).find((kind) => kind !== null) ?? null;

  return {
    courseId: course?.id ?? null,
    kind: course && keyword ? keyword : "task",
    title: titleFrom(titleWords),
    due: date ? { at: date.at, allDay: date.allDay } : null,
    estimateMinutes: estimate?.minutes ?? null,
  };
}

/** What saving still needs: a title always, and a course and a due time for a deadline. */
export function missingFor(draft: Draft): Missing[] {
  const deadline = isDeadline(draft.kind);
  return [
    ...(draft.title.trim() === "" ? (["title"] as const) : []),
    ...(deadline && draft.courseId === null ? (["course"] as const) : []),
    ...(deadline && draft.due === null ? (["due"] as const) : []),
  ];
}

/** The course a word names by its short name or code, in any case. */
export function courseNamed(word: string, courses: readonly CourseRef[]): CourseRef | null {
  const bare = bareWord(word);
  if (bare === "") return null;
  return courses.find((course) => course.shortName.toLowerCase() === bare || course.code.toLowerCase() === bare) ?? null;
}

/** `text` without the `length` characters at `index`. */
function cut(text: string, index: number, length: number): string {
  return `${text.slice(0, index)} ${text.slice(index + length)}`;
}

/** The words left as a title: no dangling "due" at the end, a capital first letter, at most 200 characters. */
function titleFrom(words: readonly string[]): string {
  const end = words.length - [...words].reverse().findIndex((word) => !DANGLING.has(bareWord(word)));
  const kept = end > words.length ? [] : words.slice(0, end);
  const title = kept.join(" ").replace(/^[\s,;:–-]+|[\s,;:–-]+$/g, "").slice(0, MAX_TITLE);
  return title.charAt(0).toUpperCase() + title.slice(1);
}
