import { MINUTE_MS } from "@/lib/date";
import { isEvent, type Course, type Task } from "./model";
import type { DatedTask } from "./sections";

/*
 * The Exams page (docs/PLANNER.md): quizzes and exams are pl_tasks, as quick
 * add makes them. An exam is ahead until it's over: its length, or an hour.
 */

/** How long a quiz or exam lasts when it has no length. */
const DEFAULT_MINUTES = 60;

export interface CourseExams {
  /** Null only for an exam whose course is gone from the list. */
  course: Course | null;
  /** Soonest first, including one under way. */
  upcoming: DatedTask[];
  /** Newest first. */
  past: DatedTask[];
}

export interface ExamBoard {
  /** The next quiz or exam, or the one under way. */
  next: DatedTask | null;
  /** Courses with a quiz or exam ahead, soonest first; then those with only past ones, by code. */
  courses: CourseExams[];
}

/** When a quiz or exam is over. */
export function examEnd(task: DatedTask): number {
  return task.dueAt + (task.estimateMinutes ?? DEFAULT_MINUTES) * MINUTE_MS;
}

const isDatedExam = (task: Task): task is DatedTask => isEvent(task.kind) && task.dueAt !== null;

/** Quizzes and exams by course: what's next, and each course's upcoming and past ones. */
export function examBoard(tasks: readonly Task[], courses: readonly Course[], now: number): ExamBoard {
  const exams = tasks.filter(isDatedExam).sort((a, b) => a.dueAt - b.dueAt || a.title.localeCompare(b.title));
  const byCourse = new Map<string, DatedTask[]>();
  for (const exam of exams) byCourse.set(exam.courseId ?? "", [...(byCourse.get(exam.courseId ?? "") ?? []), exam]);

  const courseOf = new Map(courses.map((course) => [course.id, course]));
  const boards = [...byCourse.entries()].map(([courseId, list]): CourseExams => ({
    course: courseOf.get(courseId) ?? null,
    upcoming: list.filter((exam) => examEnd(exam) > now),
    past: list.filter((exam) => examEnd(exam) <= now).reverse(),
  }));
  const firstAhead = (board: CourseExams) => board.upcoming[0]?.dueAt ?? Infinity;
  boards.sort((a, b) => firstAhead(a) - firstAhead(b) || (a.course?.code ?? "").localeCompare(b.course?.code ?? ""));

  return { next: exams.find((exam) => examEnd(exam) > now) ?? null, courses: boards };
}
