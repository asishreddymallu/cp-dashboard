import { z } from "zod";
import type { PlannerChange } from "./change";
import { NOT_THERE, type Written } from "./store";

/*
 * Marks and courses' deletion (docs/PLANNER.md, Exams and grades). Each
 * checks the owner and validates its input first; the writes use the
 * secret key.
 */

/** A pl_marks row as the server writes it. */
export interface MarkRowWrite {
  course_id: string;
  task_id: string | null;
  title: string;
  score: number | null;
  max_score: number;
  weight: number | null;
}

export interface MarkWrites {
  insertMark(row: MarkRowWrite): Promise<Written>;
  updateMark(id: string, changes: MarkRowWrite & { updated_at: string }): Promise<Written>;
  deleteMark(id: string): Promise<Written>;
  /** How many marks and live tasks (not deleted) a course has: what stops it being deleted. */
  courseHolds(courseId: string): Promise<{ ok: true; marks: number; tasks: number } | { ok: false; error: string }>;
  /** Deletes a course and the tasks of it that were deleted already. */
  deleteCourse(courseId: string): Promise<Written>;
}

export interface MarkChangeDeps {
  isOwner: () => Promise<boolean>;
  writes: MarkWrites;
  now: () => Date;
}

const SIGNED_OUT = "You're signed out. Sign in again to change your planner.";
const MAX_NUMBER = 9999.99;

const markInput = z.object({
  id: z.uuid({ error: "That isn't a mark here." }).nullable(),
  courseId: z.uuid({ error: "That isn't a course here." }),
  taskId: z.uuid({ error: "That isn't a quiz or exam here." }).nullable(),
  title: z.string().trim().min(1, { error: "Give it a title." }).max(120, { error: "A title is at most 120 characters." }),
  score: z.number().min(0, { error: "A score can't be below 0." }).max(MAX_NUMBER, { error: "That score is too big." }).nullable(),
  maxScore: z.number().gt(0, { error: "Give what it's out of, like 30." }).max(MAX_NUMBER, { error: "That maximum is too big." }),
  weight: z.number().min(0, { error: "A weight is 0 to 100 per cent." }).max(100, { error: "A weight is 0 to 100 per cent." }).nullable(),
});
const idInput = z.object({ id: z.uuid({ error: "That isn't a mark here." }) });
const courseIdInput = z.object({ id: z.uuid({ error: "That isn't a course here." }) });

/** Adds a mark, or edits one when it has an id. */
export async function saveMark(input: unknown, deps: MarkChangeDeps): Promise<PlannerChange> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = markInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { id, courseId, taskId, title, score, maxScore, weight } = parsed.data;
  const row: MarkRowWrite = { course_id: courseId, task_id: taskId, title, score, max_score: maxScore, weight };
  const written = id === null ? await deps.writes.insertMark(row) : await deps.writes.updateMark(id, { ...row, updated_at: deps.now().toISOString() });
  return settle(written, (constraint) =>
    constraint === "pl_marks_task_id_key"
      ? "That quiz or exam already has a mark: reload the page."
      : constraint === "pl_marks_course_id_fkey" || constraint === "pl_marks_task_id_fkey"
        ? "That course or exam isn't there any more: reload the page."
        : null,
  );
}

/** Deletes a mark for good: it's a number you can type again. */
export async function deleteMark(input: unknown, deps: MarkChangeDeps): Promise<PlannerChange> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = idInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  return settle(await deps.writes.deleteMark(parsed.data.id));
}

/**
 * Deletes a course nothing hangs off: one with marks or tasks says so and
 * stays (archive keeps a course and its tasks). Tasks of it you deleted
 * already go with it.
 */
export async function deleteCourse(input: unknown, deps: MarkChangeDeps): Promise<PlannerChange> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = courseIdInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const holds = await deps.writes.courseHolds(parsed.data.id);
  if (!holds.ok) return { ok: false, error: `Couldn't check the course: ${holds.error}` };
  if (holds.marks > 0) return { ok: false, error: "This course has marks: delete them first." };
  if (holds.tasks > 0) return { ok: false, error: "This course has tasks: delete them first, or archive the course to keep them." };
  return settle(await deps.writes.deleteCourse(parsed.data.id), (constraint) =>
    constraint === "pl_marks_course_id_fkey"
      ? "This course has marks: delete them first."
      : constraint === "pl_tasks_course_id_fkey"
        ? "This course has tasks: delete them first, or archive the course to keep them."
        : null,
  );
}

function invalid(error: z.ZodError): PlannerChange {
  return { ok: false, error: error.issues[0]?.message ?? "That isn't something the planner can save." };
}

function settle(written: Written, explain: (constraint: string) => string | null = () => null): PlannerChange {
  if (written.ok) return written;
  console.error("[planner] write failed:", written.error);
  if (written.error === NOT_THERE) return { ok: false, error: NOT_THERE };
  const known = written.constraint === null ? null : explain(written.constraint);
  return { ok: false, error: known ?? `Couldn't save it: ${written.error}` };
}
