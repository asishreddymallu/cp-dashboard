import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { TaskStatus } from "@/lib/planner/model";
import { supabaseReason, writeFailure } from "@/lib/supabase/reason";
import type { Decision } from "./classroom-rules";
import type { Stored } from "./store";

/*
 * The Classroom import's and the calendar sync's bookkeeping (Planner part
 * 3, round 1): pl_classroom_courses, pl_classroom_work, pl_calendar_events
 * and the lease on pl_google_connection. Server-only tables: only the secret
 * key reads or writes them. Tasks themselves are written through the
 * Planner's own writes (lib/planner/store.ts).
 */

export interface SeenCourse {
  classroomId: string;
  name: string;
  section: string | null;
  createdAt: number | null;
}

export interface ClassroomCourseRow extends SeenCourse {
  /** The Kernel course its coursework goes to. */
  courseId: string | null;
  decision: Decision;
}

/** What the import remembers of a piece of coursework. */
export interface WorkRow {
  courseworkId: string;
  classroomId: string;
  taskId: string | null;
  title: string;
  dueAt: number;
  dueAllDay: boolean;
  submissionState: string | null;
  doneByClassroom: boolean;
  link: string | null;
}

export interface TaskState {
  id: string;
  status: TaskStatus;
  deletedAt: number | null;
}

export interface KernelCourse {
  id: string;
  code: string;
  shortName: string;
  name: string;
  archivedAt: number | null;
}

export interface SyncStore {
  classroomCourses(): Promise<Stored<ClassroomCourseRow[]>>;
  /** Records the courses Classroom listed, keeping each one's link and decision. */
  saveSeenCourses(courses: readonly SeenCourse[], at: Date): Promise<Stored<null>>;
  linkCourse(classroomId: string, courseId: string | null): Promise<Stored<null>>;
  setDecision(classroomId: string, decision: Decision): Promise<Stored<null>>;
  work(classroomId: string): Promise<Stored<WorkRow[]>>;
  saveWork(rows: readonly WorkRow[], at: Date): Promise<Stored<null>>;
  taskStates(ids: readonly string[]): Promise<Stored<TaskState[]>>;
  kernelCourses(): Promise<Stored<KernelCourse[]>>;
  saveImport(at: Date, summary: unknown): Promise<Stored<null>>;
  /** Takes the one-sync-at-a-time lease for 90 s; false when another run holds it. */
  acquireLease(now: number): Promise<boolean>;
  releaseLease(): Promise<void>;
}

const NO_SECRET_KEY = "The server has no SUPABASE_SECRET_KEY, so Google can't be synced.";
export const LEASE_MS = 90_000;
const time = (text: string | null) => (text ? Date.parse(text) : null);
const iso = (at: number) => new Date(at).toISOString();

type Reply = { data: unknown; error: { message?: string } | null; status: number };

function rows<T>(reply: Reply, map: (row: Record<string, unknown>) => T): Stored<T[]> {
  if (reply.error) return { ok: false, error: supabaseReason(reply.error, reply.status) };
  return { ok: true, value: ((reply.data as Record<string, unknown>[] | null) ?? []).map(map) };
}

function done(reply: { error: { message?: string } | null; status: number }): Stored<null> {
  const failure = writeFailure(reply);
  return failure === null ? { ok: true, value: null } : { ok: false, error: failure };
}

/** The store, on `client` holding the secret key; with none, every call says so. */
export function createSupabaseSyncStore(client: SupabaseClient | null): SyncStore {
  const none = { ok: false as const, error: NO_SECRET_KEY };
  if (!client) {
    return {
      classroomCourses: async () => none,
      saveSeenCourses: async () => none,
      linkCourse: async () => none,
      setDecision: async () => none,
      work: async () => none,
      saveWork: async () => none,
      taskStates: async () => none,
      kernelCourses: async () => none,
      saveImport: async () => none,
      acquireLease: async () => false,
      releaseLease: async () => {},
    };
  }
  const courses = client.from("pl_classroom_courses");
  return {
    classroomCourses: async () =>
      rows(await courses.select("classroom_id, name, section, created_in_classroom, course_id, decision").order("name"), (row) => ({
        classroomId: String(row.classroom_id),
        name: String(row.name),
        section: (row.section as string | null) ?? null,
        createdAt: time(row.created_in_classroom as string | null),
        courseId: (row.course_id as string | null) ?? null,
        decision: row.decision as Decision,
      })),
    saveSeenCourses: async (seen, at) =>
      seen.length === 0
        ? { ok: true, value: null }
        : done(
            // Only these columns change on a course already seen: its link and decision stay.
            await courses.upsert(
              seen.map((course) => ({
                classroom_id: course.classroomId,
                name: course.name.slice(0, 750),
                section: course.section?.slice(0, 750) ?? null,
                created_in_classroom: course.createdAt === null ? null : iso(course.createdAt),
                last_seen_at: at.toISOString(),
              })),
              { onConflict: "classroom_id" },
            ),
          ),
    linkCourse: async (classroomId, courseId) => done(await courses.update({ course_id: courseId }).eq("classroom_id", classroomId)),
    setDecision: async (classroomId, decision) => done(await courses.update({ decision }).eq("classroom_id", classroomId)),
    work: async (classroomId) =>
      rows(
        await client
          .from("pl_classroom_work")
          .select("coursework_id, classroom_id, task_id, title, due_at, due_all_day, submission_state, done_by_classroom, link")
          .eq("classroom_id", classroomId),
        (row) => ({
          courseworkId: String(row.coursework_id),
          classroomId: String(row.classroom_id),
          taskId: (row.task_id as string | null) ?? null,
          title: String(row.title),
          dueAt: Date.parse(String(row.due_at)),
          dueAllDay: Boolean(row.due_all_day),
          submissionState: (row.submission_state as string | null) ?? null,
          doneByClassroom: Boolean(row.done_by_classroom),
          link: (row.link as string | null) ?? null,
        }),
      ),
    saveWork: async (work, at) =>
      work.length === 0
        ? { ok: true, value: null }
        : done(
            await client.from("pl_classroom_work").upsert(
              work.map((row) => ({
                coursework_id: row.courseworkId,
                classroom_id: row.classroomId,
                task_id: row.taskId,
                title: row.title.slice(0, 3000),
                due_at: iso(row.dueAt),
                due_all_day: row.dueAllDay,
                submission_state: row.submissionState?.slice(0, 40) ?? null,
                done_by_classroom: row.doneByClassroom,
                link: row.link?.slice(0, 2048) ?? null,
                updated_at: at.toISOString(),
              })),
              { onConflict: "coursework_id" },
            ),
          ),
    taskStates: async (ids) =>
      ids.length === 0
        ? { ok: true, value: [] }
        : rows(await client.from("pl_tasks").select("id, status, deleted_at").in("id", [...ids]), (row) => ({
            id: String(row.id),
            status: row.status as TaskStatus,
            deletedAt: time(row.deleted_at as string | null),
          })),
    kernelCourses: async () =>
      rows(await client.from("pl_courses").select("id, code, short_name, name, archived_at"), (row) => ({
        id: String(row.id),
        code: String(row.code),
        shortName: String(row.short_name),
        name: String(row.name),
        archivedAt: time(row.archived_at as string | null),
      })),
    saveImport: async (at, summary) =>
      done(await client.from("pl_google_connection").update({ last_import_at: at.toISOString(), last_import: summary }).eq("id", 1)),
    acquireLease: async (now) => {
      // Taken only when free or run out: two runs can't both get it.
      const { data, error } = await client
        .from("pl_google_connection")
        .update({ sync_lease_until: iso(now + LEASE_MS) })
        .eq("id", 1)
        .or(`sync_lease_until.is.null,sync_lease_until.lt."${iso(now)}"`)
        .select("id");
      return !error && Array.isArray(data) && data.length === 1;
    },
    releaseLease: async () => {
      await client.from("pl_google_connection").update({ sync_lease_until: null }).eq("id", 1);
    },
  };
}
