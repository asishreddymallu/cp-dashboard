import type { SupabaseClient } from "@supabase/supabase-js";
import { answer, NO_SECRET_KEY, NOT_THERE, type Written } from "@/lib/supabase/written";
import type { CourseColour, ExamPart, TaskKind, TaskSource, TaskStatus } from "./model";

// Kept here too, where the Planner's modules have always imported them.
export { answer, NOT_THERE, type Written };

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

/** The Planner's writes, made with the secret key after the owner check (lib/planner/change.ts). */
export interface PlannerWrites {
  insertCourse(row: CourseRow): Promise<Written>;
  updateCourse(id: string, changes: CourseChanges): Promise<Written>;
  insertTask(row: TaskRow): Promise<Written>;
  updateTask(id: string, changes: TaskChanges): Promise<Written>;
}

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
