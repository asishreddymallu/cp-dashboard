import type { SupabaseClient } from "@supabase/supabase-js";
import { writeFailure } from "@/lib/supabase/reason";
import type { CourseColour, ExamPart, TaskKind, TaskSource, TaskStatus } from "./model";

/** A pl_courses row as the server writes it. */
export interface CourseRow {
  code: string;
  name: string;
  short_name: string;
  credits: number | null;
  professor: string | null;
  colour: CourseColour;
  slot: string | null;
  segment_from: number | null;
  segment_to: number | null;
  room: string | null;
}

export type CourseChanges = Partial<CourseRow> & { archived_at?: string | null; updated_at?: string };

/** A pl_tasks row as the server writes it. */
export interface TaskRow {
  course_id: string | null;
  kind: TaskKind;
  title: string;
  due_at: string | null;
  due_all_day: boolean;
  estimate_minutes: number | null;
  status: TaskStatus;
  done_at: string | null;
  notes: string | null;
  source: TaskSource;
  /** A quiz's or exam's (docs/PLANNER.md, Exams); left out, they're none. */
  exam_part?: ExamPart | null;
  room?: string | null;
  syllabus?: string | null;
}

/** Where a task came from never changes once it's saved. */
export type TaskChanges = Partial<Omit<TaskRow, "source">> & { deleted_at?: string | null; updated_at?: string };

/** The row's id, or why the write failed and the constraint it broke, if it named one. */
export type Written = { ok: true; id: string } | { ok: false; error: string; constraint: string | null };

/** The Planner's writes, made with the secret key after the owner check (lib/planner/change.ts). */
export interface PlannerWrites {
  insertCourse(row: CourseRow): Promise<Written>;
  updateCourse(id: string, changes: CourseChanges): Promise<Written>;
  insertTask(row: TaskRow): Promise<Written>;
  updateTask(id: string, changes: TaskChanges): Promise<Written>;
}

/** An update that matched no row: deleted, or never there. */
export const NOT_THERE = "It isn't there any more: reload the page.";
const NO_SECRET_KEY = "The server has no SUPABASE_SECRET_KEY, so nothing can be saved.";
const CONSTRAINT = /constraint "([^"]+)"/;

interface Reply {
  data: unknown;
  error: { message?: string } | null;
  status: number;
}

/** Writes with `write`, a client holding the secret key; with none, every write says so. */
export function createSupabasePlannerWrites(write: SupabaseClient | null): PlannerWrites {
  const insert = async (table: string, row: object): Promise<Written> => {
    if (!write) return { ok: false, error: NO_SECRET_KEY, constraint: null };
    return answer(await write.from(table).insert(row).select("id").single());
  };
  const update = async (table: string, id: string, changes: object): Promise<Written> => {
    if (!write) return { ok: false, error: NO_SECRET_KEY, constraint: null };
    const reply: Reply = await write.from(table).update(changes).eq("id", id).select("id");
    return answer({ ...reply, data: Array.isArray(reply.data) ? reply.data[0] : reply.data });
  };
  return {
    insertCourse: (row) => insert("pl_courses", row),
    updateCourse: (id, changes) => update("pl_courses", id, changes),
    insertTask: (row) => insert("pl_tasks", row),
    updateTask: (id, changes) => update("pl_tasks", id, changes),
  };
}

/** A write's reply as Written: the row's id, or why it failed and the constraint it broke. */
export function answer(reply: Reply): Written {
  const failure = writeFailure(reply);
  if (failure !== null) return { ok: false, error: failure, constraint: CONSTRAINT.exec(failure)?.[1] ?? null };
  const id: unknown = (reply.data as { id?: unknown } | null | undefined)?.id;
  return typeof id === "string" ? { ok: true, id } : { ok: false, error: NOT_THERE, constraint: null };
}
