import { readDates, type FoundDate } from "./dates";
import { kindOfWord } from "./kinds";
import type { CourseRef } from "./model";
import type { Draft } from "./quick-add";

/** The longest announcement read, as much as a task's notes keep. */
export const MAX_ANNOUNCEMENT = 5000;
const MAX_SUGGESTED_TITLE = 80;

/** Words that put a date next to them forward as the due date: "submit by Friday". */
const DEADLINE_CUE = /\b(?:due|deadline|submit|submission|submissions|before|by|latest|no later than)\b/i;
/** How far before a date to look for one of them. */
const CUE_WINDOW = 40;
const GREETING = /^(?:dear|hi|hello|hey|good (?:morning|afternoon|evening))\b/i;
/** A kind word with its number, the usual title of a deadline: "Assignment 3", "Quiz #2". */
const KIND_AND_NUMBER = /\b(assignment|homework|hw|pset|quiz|lab|project|exam|mid-?sem|end-?sem)\s*(?:no\.?|number|#)?\s*(\d{1,3})\b/i;
const EDGE_PUNCTUATION = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;

/** What a pasted announcement reads as: a draft, every date found, and which one it took as the due date. */
export interface PasteReading {
  draft: Draft;
  dates: FoundDate[];
  /** The index in `dates` of the due date, or null when there are none. */
  chosen: number | null;
}

/**
 * Reads an announcement, in the browser: nothing is sent anywhere until you
 * save. The due date is the first one still to come with a deadline word
 * before it, or else the first still to come. The course is its code
 * ("CS2233" or "CS 2233") or its short name as written ("DS"). A kind word
 * counts here even without a course, as announcements are about one; the
 * form then asks for the course.
 */
export function readAnnouncement(text: string, courses: readonly CourseRef[], now: number): PasteReading {
  const body = text.slice(0, MAX_ANNOUNCEMENT);
  const dates = readDates(body, now);
  const chosen = chooseDate(body, dates, now);
  const words = body.split(/\s+/).filter(Boolean);
  const course = courseIn(body, words, courses);
  const due = chosen === null ? null : dates[chosen];

  return {
    draft: {
      courseId: course?.id ?? null,
      // An announcement's kind stands without a course; the form asks for one.
      unknownCourse: null,
      kind: words.map(kindOfWord).find((kind) => kind !== null) ?? "task",
      title: suggestTitle(body),
      due: due ? { at: due.at, allDay: due.allDay } : null,
      estimateMinutes: null,
    },
    dates,
    chosen,
  };
}

function chooseDate(body: string, dates: readonly FoundDate[], now: number): number | null {
  if (dates.length === 0) return null;
  const cued = (date: FoundDate) => DEADLINE_CUE.test(body.slice(Math.max(0, date.index - CUE_WINDOW), date.index));
  const byCue = dates.findIndex((date) => date.at >= now && cued(date));
  if (byCue >= 0) return byCue;
  const upcoming = dates.findIndex((date) => date.at >= now);
  return upcoming >= 0 ? upcoming : 0;
}

function courseIn(body: string, words: readonly string[], courses: readonly CourseRef[]): CourseRef | null {
  const byCode = courses.find((course) => codePattern(course.code).test(body));
  if (byCode) return byCode;
  const named = new Set(words.map((word) => word.replace(EDGE_PUNCTUATION, "")));
  return courses.find((course) => named.has(course.shortName) || named.has(course.shortName.toUpperCase())) ?? null;
}

/** CS2233 as written, or with a space: "CS 2233". */
function codePattern(code: string): RegExp {
  const [, letters = code, digits = ""] = /^([A-Z]+)(\d.*)$/.exec(code) ?? [];
  const escape = (part: string) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}])${escape(letters)}\\s?${escape(digits)}(?![\\p{L}\\p{N}])`, "iu");
}

function suggestTitle(body: string): string {
  const kindAndNumber = KIND_AND_NUMBER.exec(body);
  if (kindAndNumber) {
    const [, kind = "", number = ""] = kindAndNumber;
    return `${kind.charAt(0).toUpperCase()}${kind.slice(1)} ${number}`;
  }
  const line =
    body
      .split(/\r?\n/)
      .map((each) => each.trim())
      .find((each) => each !== "" && !GREETING.test(each)) ?? "";
  return cutAtWord(line, MAX_SUGGESTED_TITLE);
}

function cutAtWord(line: string, max: number): string {
  if (line.length <= max) return line;
  const cut = line.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return (space > 0 ? cut.slice(0, space) : cut).trimEnd();
}
