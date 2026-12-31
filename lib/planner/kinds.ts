import type { DeadlineKind } from "./model";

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

/** A word without the punctuation around it, in lower case. */
export function bareWord(word: string): string {
  return word.replace(EDGE_PUNCTUATION, "").toLowerCase();
}

/** The deadline kind a word names, if it names one. */
export function kindOfWord(word: string): DeadlineKind | null {
  return KEYWORDS.get(bareWord(word)) ?? null;
}

/** Whether quick add reads `word` as a kind: a course's short name can't be one. */
export function isKindKeyword(word: string): boolean {
  return kindOfWord(word) !== null;
}
