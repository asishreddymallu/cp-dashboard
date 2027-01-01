/**
 * The Planner's courses and tasks as the app uses them (docs/PLANNER.md).
 * One table holds both deadlines and to-dos: a deadline is a task whose kind
 * isn't "task", and it always has a course and a due time.
 */

export const DEADLINE_KINDS = ["assignment", "quiz", "lab", "project", "exam"] as const;
export type DeadlineKind = (typeof DEADLINE_KINDS)[number];

export const TASK_KINDS = [...DEADLINE_KINDS, "task"] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

/** An exam's part: the mid-sem or the end-sem. Other exams (a test, a viva) have none. */
export const EXAM_PARTS = ["midsem", "endsem"] as const;
export type ExamPart = (typeof EXAM_PARTS)[number];

export const EXAM_PART_LABELS: Readonly<Record<ExamPart, string>> = { midsem: "Mid-sem", endsem: "End-sem" };

export const TASK_STATUSES = ["todo", "doing", "done"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** How a task was added: by hand, from a quick-add line or a pasted announcement, or imported from Classroom. */
export const TASK_SOURCES = ["manual", "quick_add", "paste", "classroom"] as const;
export type TaskSource = (typeof TASK_SOURCES)[number];

/**
 * The eight course colours (docs/DESIGN.md), always shown beside the course's
 * short name, never alone. In the order the dataviz validator passed for the
 * dark surfaces: a new course takes the first one no active course has.
 */
export const COURSE_COLOURS = ["blue", "orange", "teal", "yellow", "pink", "green", "violet", "red"] as const;
export type CourseColour = (typeof COURSE_COLOURS)[number];

export const KIND_LABELS: Readonly<Record<TaskKind, string>> = {
  assignment: "Assignment",
  quiz: "Quiz",
  lab: "Lab",
  project: "Project",
  exam: "Exam",
  task: "To-do",
};

export const STATUS_LABELS: Readonly<Record<TaskStatus, string>> = { todo: "To do", doing: "Doing", done: "Done" };

export const isDeadline = (kind: TaskKind): kind is DeadlineKind => kind !== "task";

/** Quizzes and exams happen at a time rather than get handed in: once it passes they're over, never overdue. */
export const isEvent = (kind: TaskKind): boolean => kind === "quiz" || kind === "exam";

export interface Course {
  id: string;
  /** The institute's code, upper case: CS2233. */
  code: string;
  name: string;
  /** What quick add matches, in any case: DS. */
  shortName: string;
  credits: number | null;
  professor: string | null;
  colour: CourseColour;
  slot: string | null;
  segmentFrom: number | null;
  segmentTo: number | null;
  room: string | null;
  /** Epoch ms; archived courses are out of quick add and the pickers. */
  archivedAt: number | null;
}

/** What quick add and the paste box need of a course. */
export type CourseRef = Pick<Course, "id" | "code" | "shortName">;

export interface Task {
  id: string;
  courseId: string | null;
  kind: TaskKind;
  title: string;
  /** Epoch ms. A whole-day due is 23:59 India time that day. */
  dueAt: number | null;
  dueAllDay: boolean;
  estimateMinutes: number | null;
  status: TaskStatus;
  doneAt: number | null;
  notes: string | null;
  source: TaskSource;
  createdAt: number;
  /** An exam's part; null for anything else. */
  examPart: ExamPart | null;
  /** Where a quiz or exam is; null for anything else. */
  room: string | null;
  /** What a quiz or exam covers; null for anything else. */
  syllabus: string | null;
}
