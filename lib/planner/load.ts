import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { DAY_MS } from "@/lib/date";
import { supabaseReason } from "@/lib/supabase/reason";
import { COURSE_COLOURS, EXAM_PARTS, TASK_KINDS, TASK_SOURCES, TASK_STATUSES, type Course, type Task } from "./model";
import type { Mark } from "./marks";
import { DUE_SOON_DAYS, dueSoon } from "./sections";

/** Done tasks stay on the Tasks page this long. */
const DONE_KEPT_DAYS = 30;
/** More tasks than a semester will hold at once. */
const TASK_LIMIT = 500;

const COURSE_COLUMNS =
  "id, code, name, short_name, credits, professor, colour, slot, segment_from, segment_to, room, archived_at";
const TASK_COLUMNS =
  "id, course_id, kind, title, due_at, due_all_day, estimate_minutes, status, done_at, notes, source, created_at, exam_part, room, syllabus";

export type CoursesLoad = { ok: true; courses: Course[] } | { ok: false; error: string };
export type TasksLoad = { ok: true; tasks: Task[] } | { ok: false; error: string };

/** A timestamptz as epoch ms. */
const instant = z
  .string()
  .refine((value) => Number.isFinite(Date.parse(value)))
  .transform((value) => Date.parse(value));

const courseRows = z.array(
  z.object({
    id: z.string(),
    code: z.string(),
    name: z.string(),
    short_name: z.string(),
    // PostgREST may send a numeric as a string.
    credits: z
      .union([z.number(), z.string()])
      .nullable()
      .transform((value) => (value === null ? null : Number(value)))
      .refine((value) => value === null || Number.isFinite(value)),
    professor: z.string().nullable(),
    colour: z.enum(COURSE_COLOURS),
    slot: z.string().nullable(),
    segment_from: z.number().int().nullable(),
    segment_to: z.number().int().nullable(),
    room: z.string().nullable(),
    archived_at: instant.nullable(),
  }),
);

const taskRows = z.array(
  z.object({
    id: z.string(),
    course_id: z.string().nullable(),
    kind: z.enum(TASK_KINDS),
    title: z.string(),
    due_at: instant.nullable(),
    due_all_day: z.boolean(),
    estimate_minutes: z.number().int().nullable(),
    status: z.enum(TASK_STATUSES),
    done_at: instant.nullable(),
    notes: z.string().nullable(),
    source: z.enum(TASK_SOURCES),
    created_at: instant,
    exam_part: z.enum(EXAM_PARTS).nullable(),
    room: z.string().nullable(),
    syllabus: z.string().nullable(),
  }),
);

/** Every course, read with the signed-in session (RLS): active ones by code, then the archived. */
export async function loadCourses(supabase: SupabaseClient): Promise<CoursesLoad> {
  const { data, error, status } = await supabase.from("pl_courses").select(COURSE_COLUMNS).order("code");
  if (error) return { ok: false, error: supabaseReason(error, status) };
  const rows = courseRows.safeParse(data);
  if (!rows.success) return { ok: false, error: "Supabase returned courses in an unexpected shape." };
  const courses = rows.data
    .map(
      (row): Course => ({
        id: row.id,
        code: row.code,
        name: row.name,
        shortName: row.short_name,
        credits: row.credits,
        professor: row.professor,
        colour: row.colour,
        slot: row.slot,
        segmentFrom: row.segment_from,
        segmentTo: row.segment_to,
        room: row.room,
        archivedAt: row.archived_at,
      }),
    )
    .sort((a, b) => Number(a.archivedAt !== null) - Number(b.archivedAt !== null) || a.code.localeCompare(b.code));
  return { ok: true, courses };
}

/** The Tasks page's tasks: not deleted, and open or done in the last 30 days. */
export async function loadTasks(supabase: SupabaseClient, now: number): Promise<TasksLoad> {
  const doneSince = new Date(now - DONE_KEPT_DAYS * DAY_MS).toISOString();
  return readTasks(
    supabase
      .from("pl_tasks")
      .select(TASK_COLUMNS)
      .is("deleted_at", null)
      // The timestamp is quoted: it holds ":" and ".", which PostgREST's or() syntax reserves.
      .or(`status.neq.done,done_at.gte."${doneSince}"`)
      .order("due_at", { ascending: true, nullsFirst: false })
      .limit(TASK_LIMIT),
  );
}

/** The Due soon card's tasks: open, overdue or due within 7 days, in its order. */
export async function loadDueSoonTasks(supabase: SupabaseClient, now: number): Promise<TasksLoad> {
  const until = new Date(now + DUE_SOON_DAYS * DAY_MS).toISOString();
  const load = await readTasks(
    supabase
      .from("pl_tasks")
      .select(TASK_COLUMNS)
      .is("deleted_at", null)
      .neq("status", "done")
      .lte("due_at", until)
      .order("due_at", { ascending: true })
      .limit(TASK_LIMIT),
  );
  return load.ok ? { ok: true, tasks: dueSoon(load.tasks, now) } : load;
}

/** The Exams page's quizzes and exams, past and ahead, not deleted, by when they are. */
export async function loadExams(supabase: SupabaseClient): Promise<TasksLoad> {
  return readTasks(
    supabase
      .from("pl_tasks")
      .select(TASK_COLUMNS)
      .is("deleted_at", null)
      .in("kind", ["quiz", "exam"])
      .order("due_at", { ascending: true })
      .limit(TASK_LIMIT),
  );
}

export type MarksLoad = { ok: true; marks: Mark[] } | { ok: false; error: string };

/** PostgREST may send a numeric as a string. */
const numeric = z.union([z.number(), z.string()]).transform((value) => Number(value)).refine(Number.isFinite);

const markRowsSchema = z.array(
  z.object({
    id: z.string(),
    course_id: z.string(),
    task_id: z.string().nullable(),
    title: z.string(),
    score: numeric.nullable(),
    max_score: numeric,
    weight: numeric.nullable(),
  }),
);

/** Every mark, read with the signed-in session (RLS), oldest first. */
export async function loadMarks(supabase: SupabaseClient): Promise<MarksLoad> {
  const { data, error, status } = await supabase
    .from("pl_marks")
    .select("id, course_id, task_id, title, score, max_score, weight")
    .order("created_at", { ascending: true });
  if (error) return { ok: false, error: supabaseReason(error, status) };
  const rows = markRowsSchema.safeParse(data);
  if (!rows.success) return { ok: false, error: "Supabase returned marks in an unexpected shape." };
  return {
    ok: true,
    marks: rows.data.map((row) => ({
      id: row.id,
      courseId: row.course_id,
      taskId: row.task_id,
      title: row.title,
      score: row.score,
      maxScore: row.max_score,
      weight: row.weight,
    })),
  };
}

async function readTasks(
  query: PromiseLike<{ data: unknown; error: { message?: string } | null; status: number }>,
): Promise<TasksLoad> {
  const { data, error, status } = await query;
  if (error) return { ok: false, error: supabaseReason(error, status) };
  const rows = taskRows.safeParse(data);
  if (!rows.success) return { ok: false, error: "Supabase returned tasks in an unexpected shape." };
  return {
    ok: true,
    tasks: rows.data.map((row) => ({
      id: row.id,
      courseId: row.course_id,
      kind: row.kind,
      title: row.title,
      dueAt: row.due_at,
      dueAllDay: row.due_all_day,
      estimateMinutes: row.estimate_minutes,
      status: row.status,
      doneAt: row.done_at,
      notes: row.notes,
      source: row.source,
      createdAt: row.created_at,
      examPart: row.exam_part,
      room: row.room,
      syllabus: row.syllabus,
    })),
  };
}
