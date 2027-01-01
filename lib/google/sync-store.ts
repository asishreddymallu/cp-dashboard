import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CourseColour, TaskKind, TaskStatus } from "@/lib/planner/model";
import { supabaseReason, writeFailure } from "@/lib/supabase/reason";
import type { EventTime, Mapping, SyncTask } from "./calendar-rules";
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
  /** When the import made its task: see classroom-rules.ts WorkRecord. */
  taskCreatedAt: number | null;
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
  colour: CourseColour;
  archivedAt: number | null;
}

export interface LastRuns {
  lastImportAt: number | null;
  lastImport: unknown;
  lastSyncAt: number | null;
  lastSync: unknown;
}

export interface SyncState {
  calendarId: string | null;
  syncToken: string | null;
  lastImportAt: number | null;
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
  /** The last import's and the last calendar sync's time and summary, as stored. */
  lastRuns(): Promise<Stored<LastRuns>>;
  /** The Kernel calendar, Google's bookmark for it, and when Classroom was last imported. */
  syncState(): Promise<Stored<SyncState>>;
  calendarMappings(): Promise<Stored<Mapping[]>>;
  saveMapping(mapping: Mapping, at: Date): Promise<Stored<null>>;
  deleteMapping(taskId: string): Promise<Stored<null>>;
  /** Open tasks due since `since`, and the tasks with ids `ids` whatever they are. */
  syncTasks(ids: readonly string[], since: number): Promise<Stored<SyncTask[]>>;
  saveCalendarSync(at: Date, run: { calendarId: string; syncToken: string | null; summary: unknown }): Promise<Stored<null>>;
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
      syncState: async () => none,
      lastRuns: async () => none,
      calendarMappings: async () => none,
      saveMapping: async () => none,
      deleteMapping: async () => none,
      syncTasks: async () => none,
      saveCalendarSync: async () => none,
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
          .select("coursework_id, classroom_id, task_id, title, due_at, due_all_day, submission_state, done_by_classroom, link, task_created_at")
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
          taskCreatedAt: time(row.task_created_at as string | null),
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
                task_created_at: row.taskCreatedAt === null ? null : iso(row.taskCreatedAt),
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
      rows(await client.from("pl_courses").select("id, code, short_name, name, colour, archived_at"), (row) => ({
        id: String(row.id),
        code: String(row.code),
        shortName: String(row.short_name),
        name: String(row.name),
        colour: row.colour as CourseColour,
        archivedAt: time(row.archived_at as string | null),
      })),
    saveImport: async (at, summary) =>
      done(await client.from("pl_google_connection").update({ last_import_at: at.toISOString(), last_import: summary }).eq("id", 1)),
    syncState: async () => {
      const { data, error, status } = await client
        .from("pl_google_connection")
        .select("kernel_calendar_id, calendar_sync_token, last_import_at")
        .eq("id", 1)
        .maybeSingle<{ kernel_calendar_id: string | null; calendar_sync_token: string | null; last_import_at: string | null }>();
      if (error) return { ok: false, error: supabaseReason(error, status) };
      return {
        ok: true,
        value: { calendarId: data?.kernel_calendar_id ?? null, syncToken: data?.calendar_sync_token ?? null, lastImportAt: time(data?.last_import_at ?? null) },
      };
    },
    lastRuns: async () => {
      const { data, error, status } = await client
        .from("pl_google_connection")
        .select("last_import_at, last_import, last_sync_at, last_sync")
        .eq("id", 1)
        .maybeSingle<{ last_import_at: string | null; last_import: unknown; last_sync_at: string | null; last_sync: unknown }>();
      if (error) return { ok: false, error: supabaseReason(error, status) };
      return {
        ok: true,
        value: {
          lastImportAt: time(data?.last_import_at ?? null),
          lastImport: data?.last_import ?? null,
          lastSyncAt: time(data?.last_sync_at ?? null),
          lastSync: data?.last_sync ?? null,
        },
      };
    },
    calendarMappings: async () =>
      rows(
        await client.from("pl_calendar_events").select("task_id, event_id, etag, start_at, end_at, all_day, task_synced_at, event_updated_at"),
        (row): Mapping => ({
          taskId: String(row.task_id),
          eventId: String(row.event_id),
          etag: (row.etag as string | null) ?? null,
          time: row.all_day
            ? { kind: "allDay", day: String(row.all_day) }
            : { kind: "timed", start: Date.parse(String(row.start_at)), end: Date.parse(String(row.end_at)) },
          taskSyncedAt: Date.parse(String(row.task_synced_at)),
          eventUpdatedAt: Date.parse(String(row.event_updated_at)),
        }),
      ),
    saveMapping: async (mapping, at) =>
      done(
        await client.from("pl_calendar_events").upsert(
          {
            task_id: mapping.taskId,
            event_id: mapping.eventId,
            etag: mapping.etag?.slice(0, 256) ?? null,
            ...timeColumns(mapping.time),
            task_synced_at: iso(mapping.taskSyncedAt),
            event_updated_at: iso(mapping.eventUpdatedAt),
            synced_at: at.toISOString(),
          },
          { onConflict: "task_id" },
        ),
      ),
    deleteMapping: async (taskId) => done(await client.from("pl_calendar_events").delete().eq("task_id", taskId)),
    syncTasks: async (ids, since) => {
      const columns = "id, course_id, kind, title, due_at, due_all_day, estimate_minutes, status, deleted_at, updated_at, notes, room";
      const [open, mapped] = await Promise.all([
        client.from("pl_tasks").select(columns).neq("status", "done").is("deleted_at", null).gte("due_at", iso(since)),
        ids.length === 0 ? Promise.resolve({ data: [], error: null, status: 200 }) : client.from("pl_tasks").select(columns).in("id", [...ids]),
      ]);
      const read = [rows(open, syncTaskOf), rows(mapped, syncTaskOf)];
      const failed = read.find((each) => !each.ok);
      if (failed && !failed.ok) return failed;
      const byId = new Map(read.flatMap((each) => (each.ok ? each.value : [])).map((task) => [task.id, task]));
      return { ok: true, value: [...byId.values()] };
    },
    saveCalendarSync: async (at, run) =>
      done(
        await client
          .from("pl_google_connection")
          .update({
            kernel_calendar_id: run.calendarId,
            ...(run.syncToken ? { calendar_sync_token: run.syncToken.slice(0, 4096) } : {}),
            last_sync_at: at.toISOString(),
            last_sync: run.summary,
          })
          .eq("id", 1),
      ),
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

function timeColumns(time: EventTime) {
  return time.kind === "allDay"
    ? { all_day: time.day, start_at: null, end_at: null }
    : { all_day: null, start_at: iso(time.start), end_at: iso(time.end) };
}

function syncTaskOf(row: Record<string, unknown>): SyncTask {
  return {
    id: String(row.id),
    courseId: (row.course_id as string | null) ?? null,
    kind: row.kind as TaskKind,
    title: String(row.title),
    dueAt: time(row.due_at as string | null),
    dueAllDay: Boolean(row.due_all_day),
    estimateMinutes: (row.estimate_minutes as number | null) ?? null,
    status: row.status as TaskStatus,
    deletedAt: time(row.deleted_at as string | null),
    updatedAt: Date.parse(String(row.updated_at)),
    notes: (row.notes as string | null) ?? null,
    room: (row.room as string | null) ?? null,
  };
}
