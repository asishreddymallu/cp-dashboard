import { IST_OFFSET_MS, MONTHS, istDayAt } from "@/lib/date";
import { examPartOf, kindOfWord } from "@/lib/planner/kinds";
import type { DeadlineKind, TaskStatus } from "@/lib/planner/model";
import { SEMESTER } from "@/lib/planner/semester";
import type { TaskChanges, TaskRow } from "@/lib/planner/store";

/*
 * The Classroom import's rules (Planner part 3, round 1), kept free of
 * Google's API so they can be tested on their own: which courses are this
 * semester's, which Kernel course a Classroom course is, and what each piece
 * of coursework does to its task.
 */

export type Decision = "auto" | "include" | "skip";

export interface ClassroomCourseFacts {
  name: string;
  section: string | null;
  /** When Classroom made the course, epoch ms. */
  createdAt: number | null;
}

/** Whether a Classroom course is imported, and why, in words for the settings page. */
export interface TermVerdict {
  importing: boolean;
  reason: string;
}

const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"] as const;
/** A month, spelt out or short, and nothing else: "Marketing" isn't March. */
const MONTH =
  "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
/**
 * "Sep 2026", "September 2026", "Jan-Apr 2027": the first month, with the year
 * after the range. No letter right before the month ("Marketing" isn't March)
 * and no digit right after the year, but an underscore or a digit may touch
 * them: "laboratory_Jan-Apr 2026" says Jan 2026.
 */
const MONTH_YEAR = new RegExp(`(?<![a-z])${MONTH}(?:\\s*[-–/]\\s*${MONTH})?[\\s,_]*(20\\d{2})(?!\\d)`, "i");

/**
 * Is a Classroom course this semester's? Classroom has no term, and keeps
 * last semester's courses active. Your decision comes first; then a month
 * and year in its name or section; then when Classroom made it.
 */
export function termOf(course: ClassroomCourseFacts, decision: Decision): TermVerdict {
  if (decision === "include") return { importing: true, reason: "Included by you" };
  if (decision === "skip") return { importing: false, reason: "Skipped by you" };

  const named = MONTH_YEAR.exec(`${course.name} ${course.section ?? ""}`);
  if (named) {
    const [text = "", month = "", , year = ""] = named;
    const label = `${text.split(/[\s,\-–/_]/)[0]?.replace(/\.$/, "")} ${year}`;
    const at = Date.UTC(Number(year), MONTH_NAMES.indexOf(month.slice(0, 3).toLowerCase() as (typeof MONTH_NAMES)[number]), 1);
    if (at < SEMESTER.cutoff) return { importing: false, reason: `An earlier semester: its name says ${label}` };
    if (at > SEMESTER.end) return { importing: false, reason: `A later semester: its name says ${label}` };
    return { importing: true, reason: `This semester: its name says ${label}` };
  }

  if (course.createdAt !== null) {
    const made = `made in Classroom on ${dayMonthYear(course.createdAt)}`;
    return course.createdAt >= SEMESTER.cutoff
      ? { importing: true, reason: `This semester: ${made}` }
      : { importing: false, reason: `An earlier semester: ${made}` };
  }
  return { importing: false, reason: "Can't tell which semester: include it if it's this one" };
}

/** "28 Dec 2026", in India time. */
function dayMonthYear(at: number): string {
  const ist = new Date(at + IST_OFFSET_MS);
  return `${ist.getUTCDate()} ${MONTHS[ist.getUTCMonth()]} ${ist.getUTCFullYear()}`;
}

/**
 * Letters and 4 digits, with at most one space or a hyphen between: MA 2120,
 * CS2233, EE1030A, MA-2120. "SDF - 2026" is a title and a year, not a code.
 */
const CODE = /\b([a-z]{2,4})(?:\s|-)?(\d{4})([a-z]?)\b/gi;
/** Words before a year that aren't course codes: "Sep 2026", "Sem 2026". */
const NOT_CODES: ReadonlySet<string> = new Set([...MONTH_NAMES, "sept", "sem", "june", "july"]);

/** The course codes in Classroom's text, as Kernel keeps them: upper case, no space. */
export function courseCodesIn(...texts: readonly string[]): string[] {
  const codes = new Set<string>();
  for (const text of texts) {
    for (const [, letters = "", digits = "", suffix = ""] of text.matchAll(CODE)) {
      if (!NOT_CODES.has(letters.toLowerCase())) codes.add(`${letters}${digits}${suffix}`.toUpperCase());
    }
  }
  return [...codes];
}

const MONTH_YEARS = new RegExp(MONTH_YEAR.source, "gi");
const YEAR = /(?<!\d)20\d{2}(?!\d)/g;
const EMPTY_BRACKETS = /\(\s*\)/g;
const EDGE_SEPARATORS = /^[\s:;,\-–|_/]+|[\s:;,\-–|_/]+$/g;
const LONE_BRACKETS = /^\(([^()]+)\)$/;
/** pl_courses.name holds this much. */
const MAX_COURSE_NAME = 120;

/**
 * The name "Add as a course" suggests: Classroom's name without its course
 * codes, months and years, or the separators they leave. A name that was all
 * of those stays whole, for you to edit.
 * "2027-AI1110-AI5030 (Probability)" is "Probability".
 */
export function suggestedCourseName(name: string): string {
  const rest = name
    .replace(MONTH_YEARS, " ")
    .replace(CODE, (code, letters: string) => (NOT_CODES.has(letters.toLowerCase()) ? code : " "))
    .replace(YEAR, " ")
    .replace(EMPTY_BRACKETS, " ")
    .replace(/\s{2,}/g, " ")
    .replace(EDGE_SEPARATORS, "");
  const unwrapped = LONE_BRACKETS.exec(rest)?.[1]?.trim() ?? rest;
  return (unwrapped || name.trim()).slice(0, MAX_COURSE_NAME);
}

/** The active Kernel course a Classroom course names by its code, if one does. */
export function matchCourse(
  texts: readonly string[],
  courses: readonly { id: string; code: string; archivedAt: number | null }[],
): string | null {
  for (const code of courseCodesIn(...texts)) {
    const course = courses.find((each) => each.archivedAt === null && each.code === code);
    if (course) return course.id;
  }
  return null;
}

/** A kind word in the title (quiz, lab, exam…), as quick add reads them; otherwise an assignment. */
export function kindOfCoursework(title: string): DeadlineKind {
  return title.split(/\s+/).map(kindOfWord).find((kind) => kind !== null) ?? "assignment";
}

export interface ClassroomDate {
  year: number;
  month: number;
  day: number;
}

/** Classroom leaves out a zero hour or minute. */
export interface ClassroomTime {
  hours?: number;
  minutes?: number;
}

const UTC_NO_TIME = { hours: 23, minutes: 59 };

/**
 * When coursework is due, in Kernel's terms. Classroom's date and time are
 * UTC. With no time (or Classroom's own 23:59 UTC for "no time"), it's due
 * 23:59 India time that day; a time that is 23:59 India time is the same.
 */
export function dueOfCoursework(date: ClassroomDate | undefined, time: ClassroomTime | undefined): { at: number; allDay: boolean } | null {
  if (!date) return null;
  const day = `${date.year}-${String(date.month).padStart(2, "0")}-${String(date.day).padStart(2, "0")}`;
  const wholeDay = { at: istDayAt(day, 23, 59), allDay: true };
  if (!time || (time.hours === UTC_NO_TIME.hours && time.minutes === UTC_NO_TIME.minutes)) return wholeDay;
  const at = Date.UTC(date.year, date.month - 1, date.day, time.hours ?? 0, time.minutes ?? 0);
  return at === wholeDay.at ? wholeDay : { at, allDay: false };
}

/**
 * What your submission does to the task: turned in or returned marks it
 * done; unsubmitting reopens it only if Classroom had marked it done.
 */
export function statusAfterSubmission(
  state: string | null,
  task: { status: TaskStatus; doneByClassroom: boolean },
): { status: TaskStatus; doneByClassroom: boolean } | null {
  if ((state === "TURNED_IN" || state === "RETURNED") && task.status !== "done") return { status: "done", doneByClassroom: true };
  if (state === "RECLAIMED_BY_STUDENT" && task.status === "done" && task.doneByClassroom) return { status: "todo", doneByClassroom: false };
  return null;
}

/** A piece of coursework as the import reads it. */
export interface Coursework {
  id: string;
  title: string;
  due: { at: number; allDay: boolean } | null;
  link: string | null;
  /** Your submission's state, or null when there's none. */
  submissionState: string | null;
  submittedAt: number | null;
}

/** What the import remembers of a piece of coursework: what Classroom said last time. */
export interface WorkRecord {
  /** Null while its course has no Kernel course. */
  taskId: string | null;
  title: string;
  dueAt: number;
  dueAllDay: boolean;
  doneByClassroom: boolean;
  /** When the import made its task; set and no task means the task was deleted for good. */
  taskCreatedAt: number | null;
}

export type WorkPlan =
  | { action: "skip"; reason: "no_due" | "before_semester" }
  | { action: "wait" }
  | { action: "keep" }
  | { action: "create"; task: TaskRow; doneByClassroom: boolean }
  | { action: "update"; taskId: string; changes: TaskChanges; doneByClassroom: boolean };

const MAX_TITLE = 200;

interface WorkInput {
  work: Coursework;
  record: WorkRecord | null;
  /** The task the record points to, if it still exists. */
  task: { id: string; status: TaskStatus; deletedAt: number | null } | null;
  /** The Kernel course its Classroom course is linked to. */
  courseId: string | null;
  now: number;
}

/**
 * What to do with one piece of coursework. It's imported once: a task you
 * deleted is never made again, and only what Classroom itself changed since
 * last time is copied, so your own edits and moves stay.
 */
export function planWork({ work, record, task, courseId, now }: WorkInput): WorkPlan {
  // Made once and deleted for good since: never made again.
  if (record?.taskCreatedAt != null && (record.taskId === null || task === null)) return { action: "keep" };
  const imported = record !== null && record.taskId !== null && task !== null;
  if (!imported) {
    if (!work.due) return { action: "skip", reason: "no_due" };
    if (work.due.at < SEMESTER.start) return { action: "skip", reason: "before_semester" };
    if (courseId === null) return { action: "wait" };
    return createPlan(work, work.due, courseId, now);
  }
  if (task.deletedAt !== null) return { action: "keep" };

  const changes: TaskChanges = {};
  if (work.title !== record.title) changes.title = work.title.slice(0, MAX_TITLE);
  if (work.due && (work.due.at !== record.dueAt || work.due.allDay !== record.dueAllDay)) {
    changes.due_at = new Date(work.due.at).toISOString();
    changes.due_all_day = work.due.allDay;
  }
  const status = statusAfterSubmission(work.submissionState, { status: task.status, doneByClassroom: record.doneByClassroom });
  if (status) {
    changes.status = status.status;
    changes.done_at = status.status === "done" ? new Date(work.submittedAt ?? now).toISOString() : null;
  }
  if (Object.keys(changes).length === 0) return { action: "keep" };
  return { action: "update", taskId: task.id, changes, doneByClassroom: status?.doneByClassroom ?? record.doneByClassroom };
}

function createPlan(work: Coursework, due: { at: number; allDay: boolean }, courseId: string, now: number): WorkPlan {
  const status = statusAfterSubmission(work.submissionState, { status: "todo", doneByClassroom: false });
  const done = status?.status === "done";
  const kind = kindOfCoursework(work.title);
  const part = examPartOf(kind, work.title);
  return {
    action: "create",
    task: {
      course_id: courseId,
      kind,
      title: work.title.slice(0, MAX_TITLE),
      due_at: new Date(due.at).toISOString(),
      due_all_day: due.allDay,
      estimate_minutes: null,
      status: done ? "done" : "todo",
      done_at: done ? new Date(work.submittedAt ?? now).toISOString() : null,
      notes: work.link,
      source: "classroom",
      // "Mid-sem exam" from Classroom is the mid-sem, as quick add reads it.
      ...(part ? { exam_part: part } : {}),
    },
    doneByClassroom: done,
  };
}
