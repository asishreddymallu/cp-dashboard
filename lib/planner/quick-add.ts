import { readDates } from "./dates";
import { findEstimate } from "./estimate";
import { bareWord, isDateWord, kindOfWord, trimPunctuation } from "./kinds";
import { isDeadline, type CourseRef, type TaskKind } from "./model";

/** What a quick-add line or a pasted announcement reads as, before you check and save it. */
export interface Draft {
  courseId: string | null;
  /** A course the line named that you haven't added, as written: "CA" in "CA quiz 2" with no CA. */
  unknownCourse: string | null;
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
 * course, so "test the login page" stays a to-do. A word that looks like a
 * course right before the kind word ("CA quiz", "ma1110 assignment") counts
 * as one you haven't added: the kind stays, and the form asks for the
 * course. What's left is the title.
 */
export function parseQuickAdd(line: string, courses: readonly CourseRef[], now: number): Draft {
  const text = line.slice(0, MAX_LINE).trim();
  const estimate = findEstimate(text);
  const withoutEstimate = estimate ? cut(text, estimate.index, estimate.length) : text;
  const [date] = readDates(withoutEstimate, now);
  const rest = date ? cut(withoutEstimate, date.index, date.text.length) : withoutEstimate;

  const words = rest.split(/\s+/).filter(Boolean);
  const knownAt = words.findIndex((word) => courseNamed(word, courses) !== null);
  const course = knownAt >= 0 ? courseNamed(words[knownAt] ?? "", courses) : null;
  const keywordAt = words.findIndex((word, index) => index !== knownAt && kindOfWord(word) !== null);
  const keyword = keywordAt >= 0 ? kindOfWord(words[keywordAt] ?? "") : null;
  const before = words[keywordAt - 1] ?? "";
  const unknownAt = course === null && keywordAt > 0 && looksLikeCourse(before) ? keywordAt - 1 : -1;
  const courseAt = course ? knownAt : unknownAt;

  return {
    courseId: course?.id ?? null,
    unknownCourse: unknownAt >= 0 ? trimPunctuation(before) : null,
    kind: courseAt >= 0 && keyword ? keyword : "task",
    title: titleFrom(words.filter((_, index) => index !== courseAt)),
    due: date ? { at: date.at, allDay: date.allDay } : null,
    estimateMinutes: estimate?.minutes ?? null,
  };
}

/**
 * Whether a word you haven't added as a course still reads as one: a short
 * name in capitals ("CA", "OS") or a code in any case ("ma1110").
 * One letter, a word in lower case, a kind word or a date word doesn't.
 */
function looksLikeCourse(word: string): boolean {
  const bare = trimPunctuation(word);
  if (!/^[A-Za-z][A-Za-z0-9]{1,11}$/.test(bare) || kindOfWord(bare) !== null || isDateWord(bare)) return false;
  return bare === bare.toUpperCase() || CODE_SHAPE.test(bare);
}

/** An institute code in any case: letters, then at least three digits, as in MA1110 or cs2233. */
const CODE_SHAPE = /^[A-Za-z]{2,}\d{3,}[A-Za-z]?$/;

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
