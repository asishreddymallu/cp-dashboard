import type { DeadlineKind, ExamPart, TaskKind } from "./model";

/** The words quick add and the paste box read as a deadline's kind (decision 2 of the Planner part 1 plan). */
const KEYWORDS: ReadonlyMap<string, DeadlineKind> = new Map([
  ["assignment", "assignment"],
  ["assignments", "assignment"],
  ["asgn", "assignment"],
  ["hw", "assignment"],
  ["homework", "assignment"],
  ["pset", "assignment"],
  ["quiz", "quiz"],
  ["quizzes", "quiz"],
  ["lab", "lab"],
  ["labs", "lab"],
  ["project", "project"],
  ["proj", "project"],
  ["exam", "exam"],
  ["exams", "exam"],
  ["midsem", "exam"],
  ["mid-sem", "exam"],
  ["endsem", "exam"],
  ["end-sem", "exam"],
  ["test", "exam"],
]);

/** Punctuation around a word, as in "quiz:" or "(lab)". */
const EDGE_PUNCTUATION = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;

/** A word without the punctuation around it, as written: "(CA)" is "CA". */
export function trimPunctuation(word: string): string {
  return word.replace(EDGE_PUNCTUATION, "");
}

/** A word without the punctuation around it, in lower case. */
export function bareWord(word: string): string {
  return trimPunctuation(word).toLowerCase();
}

/** The deadline kind a word names, if it names one. */
export function kindOfWord(word: string): DeadlineKind | null {
  return KEYWORDS.get(bareWord(word)) ?? null;
}

/** Whether quick add reads `word` as a kind: a course's short name can't be one. */
export function isKindKeyword(word: string): boolean {
  return kindOfWord(word) !== null;
}

/**
 * Words quick add's date reader (chrono-node) takes as a date on their own,
 * or with a number: weekdays, months and "today"-like words. A course short
 * named SAT would be read as Saturday, and lost as a course.
 */
const DATE_WORDS: ReadonlySet<string> = new Set([
  ...["mon", "monday", "tue", "tues", "tuesday", "wed", "weds", "wednesday", "thu", "thur", "thurs", "thursday"],
  ...["fri", "friday", "sat", "saturday", "sun", "sunday"],
  ...["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec"],
  ...["today", "tomorrow", "tmr", "tonight", "yesterday", "now", "noon", "midnight"],
]);

/** Whether quick add reads `word` as a date: a course's short name can't be one either. */
export function isDateWord(word: string): boolean {
  return DATE_WORDS.has(bareWord(word));
}

const MIDSEM = /\b(?:mid[\s-]?sem(?:ester)?|midterm)\b/i;
const ENDSEM = /\b(?:end[\s-]?sem(?:ester)?)\b/i;

/** An exam's part from its title: "Midsem", "Mid-sem exam", "End semester". Only an exam has one. */
export function examPartOf(kind: TaskKind, title: string): ExamPart | null {
  if (kind !== "exam") return null;
  if (MIDSEM.test(title)) return "midsem";
  return ENDSEM.test(title) ? "endsem" : null;
}
