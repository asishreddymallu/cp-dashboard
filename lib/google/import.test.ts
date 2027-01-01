import { describe, expect, test } from "vitest";
import type { PlannerWrites, TaskChanges, TaskRow } from "@/lib/planner/store";
import { fakeFetch, jsonResponse } from "@/test/fake-fetch";
import { googleApi } from "./api";
import { importClassroom } from "./import";
import type { ClassroomCourseRow, SyncStore, TaskState, WorkRow } from "./sync-store";

const NOW = Date.parse("2027-01-05T10:00:00+05:30");
const API = "https://classroom.googleapis.com/v1";

/** Classroom's replies: three active courses, one of them last semester's. */
function classroomRoute(submissionState = "CREATED") {
  return (url: string): Response | undefined => {
    const { pathname } = new URL(url);
    if (pathname === "/v1/courses") {
      return jsonResponse({
        courses: [
          { id: "old", name: "MA 2120 - Sep 2026", creationTime: "2026-08-03T05:00:00Z" },
          { id: "ds", name: "CS2233: Data Structures", creationTime: "2026-12-28T05:00:00Z" },
          { id: "ca", name: "Computer Architecture", section: "Jan 2027" },
        ],
      });
    }
    if (pathname === "/v1/courses/ds/courseWork") {
      return jsonResponse({
        courseWork: [
          { id: "w1", title: "Assignment 1", dueDate: { year: 2027, month: 1, day: 8 }, dueTime: { hours: 18, minutes: 29 } },
          { id: "w0", title: "Old quiz", dueDate: { year: 2026, month: 12, day: 1 } },
        ],
      });
    }
    if (pathname === "/v1/courses/ds/courseWork/-/studentSubmissions") {
      return jsonResponse({ studentSubmissions: [{ courseWorkId: "w1", state: submissionState, updateTime: "2027-01-06T10:00:00Z" }] });
    }
    if (pathname === "/v1/courses/ca/courseWork") {
      return jsonResponse({ courseWork: [{ id: "c1", title: "Lab 1", dueDate: { year: 2027, month: 1, day: 12 } }] });
    }
    if (pathname === "/v1/courses/ca/courseWork/-/studentSubmissions") return jsonResponse({});
    if (url.startsWith(`${API}/courses/old`)) throw new Error("last semester's course was read");
    return undefined;
  };
}

const classroom = (submissionState = "CREATED") => fakeFetch(classroomRoute(submissionState));

/** The database in memory: Classroom's bookkeeping, and the tasks the import writes. */
function memory() {
  const state = {
    courses: new Map<string, ClassroomCourseRow>(),
    work: new Map<string, WorkRow>(),
    tasks: new Map<string, TaskRow & { id: string; deleted_at: string | null }>(),
    saved: [] as unknown[],
  };
  const ok = <T>(value: T) => Promise.resolve({ ok: true as const, value });
  const store: Pick<SyncStore, "classroomCourses" | "saveSeenCourses" | "linkCourse" | "work" | "saveWork" | "taskStates" | "kernelCourses" | "saveImport"> = {
    classroomCourses: () => ok([...state.courses.values()]),
    saveSeenCourses: (seen) => {
      for (const course of seen) {
        const before = state.courses.get(course.classroomId);
        state.courses.set(course.classroomId, { courseId: null, decision: "auto", ...before, ...course });
      }
      return ok(null);
    },
    linkCourse: (classroomId, courseId) => {
      const course = state.courses.get(classroomId);
      if (course) state.courses.set(classroomId, { ...course, courseId });
      return ok(null);
    },
    work: (classroomId) => ok([...state.work.values()].filter((row) => row.classroomId === classroomId)),
    saveWork: (rows) => {
      for (const row of rows) state.work.set(row.courseworkId, row);
      return ok(null);
    },
    taskStates: (ids) =>
      ok(
        ids.flatMap((id): TaskState[] => {
          const task = state.tasks.get(id);
          return task ? [{ id, status: task.status, deletedAt: task.deleted_at ? Date.parse(task.deleted_at) : null }] : [];
        }),
      ),
    kernelCourses: () => ok([{ id: "k-ds", code: "CS2233", shortName: "DS", name: "Data Structures", colour: "blue", archivedAt: null }]),
    saveImport: (_, summary) => {
      state.saved.push(summary);
      return ok(null);
    },
  };
  let next = 0;
  const writes: PlannerWrites = {
    insertCourse: async () => ({ ok: false, error: "unused", constraint: null }),
    updateCourse: async () => ({ ok: false, error: "unused", constraint: null }),
    insertTask: async (row: TaskRow) => {
      next += 1;
      state.tasks.set(`t${next}`, { ...row, id: `t${next}`, deleted_at: null });
      return { ok: true, id: `t${next}` };
    },
    updateTask: async (id: string, changes: TaskChanges) => {
      const task = state.tasks.get(id);
      if (!task) return { ok: false, error: "gone", constraint: null };
      state.tasks.set(id, { ...task, ...(changes as Partial<TaskRow>), deleted_at: changes.deleted_at ?? task.deleted_at });
      return { ok: true, id };
    },
  };
  return { state, store: store as SyncStore, writes };
}

describe("importClassroom", () => {
  test("imports this semester's coursework as deadlines under the matching Kernel course, and says what it did", async () => {
    const { state, store, writes } = memory();

    const run = await importClassroom({ api: googleApi("a", classroom()), store, writes, now: NOW });

    expect(run).toEqual({
      ok: true,
      summary: { courses: 3, importing: 2, created: 1, updated: 0, waiting: 1, errors: [] },
    });
    expect([...state.tasks.values()]).toEqual([
      expect.objectContaining({ course_id: "k-ds", title: "Assignment 1", kind: "assignment", due_all_day: true, source: "classroom", status: "todo" }),
    ]);
    expect(state.courses.get("ds")?.courseId).toBe("k-ds");
    expect(state.work.get("c1")).toMatchObject({ taskId: null, title: "Lab 1" });
    expect(state.work.has("w0")).toBe(false);
    expect(state.saved).toHaveLength(1);
  });

  test("never makes a duplicate: a second run keeps the one task", async () => {
    const { state, store, writes } = memory();

    await importClassroom({ api: googleApi("a", classroom()), store, writes, now: NOW });
    const again = await importClassroom({ api: googleApi("a", classroom()), store, writes, now: NOW });

    expect(again).toMatchObject({ ok: true, summary: { created: 0, updated: 0 } });
    expect(state.tasks.size).toBe(1);
  });

  test("a task deleted for good is never made again, though its record now looks like one waiting for a course", async () => {
    const { state, store, writes } = memory();
    await importClassroom({ api: googleApi("a", classroom()), store, writes, now: NOW });

    // What "on delete set null" leaves when the task row itself is deleted.
    state.tasks.clear();
    const row = state.work.get("w1");
    if (row) state.work.set("w1", { ...row, taskId: null });
    const again = await importClassroom({ api: googleApi("a", classroom()), store, writes, now: NOW });

    expect(again).toMatchObject({ ok: true, summary: { created: 0 } });
    expect(state.tasks.size).toBe(0);
    expect(state.work.get("w1")?.taskCreatedAt).toBe(NOW);
  });

  test("turned-in work is marked done on the next run", async () => {
    const { state, store, writes } = memory();

    await importClassroom({ api: googleApi("a", classroom()), store, writes, now: NOW });
    const turnedIn = await importClassroom({ api: googleApi("a", classroom("TURNED_IN")), store, writes, now: NOW });

    expect(turnedIn).toMatchObject({ ok: true, summary: { updated: 1 } });
    expect([...state.tasks.values()][0]).toMatchObject({ status: "done", done_at: "2027-01-06T10:00:00.000Z" });
  });

  test("a course Classroom refuses is reported, and the others still import", async () => {
    const { store, writes } = memory();
    const fetchFn = fakeFetch((url) =>
      new URL(url).pathname.startsWith("/v1/courses/ca")
        ? jsonResponse({ error: { code: 403, message: "No", status: "PERMISSION_DENIED" } }, 403)
        : undefined,
      classroomRoute(),
    );

    const run = await importClassroom({ api: googleApi("a", fetchFn), store, writes, now: NOW });

    expect(run).toMatchObject({ ok: true, summary: { created: 1, errors: ["Computer Architecture: Google refused: IITH's settings may not allow this."] } });
  });

  test("a task Kernel couldn't write is reported, not dropped", async () => {
    const { store, writes } = memory();
    const failing = { ...writes, insertTask: async () => ({ ok: false as const, error: "A title is at most 200 characters.", constraint: null }) };

    const run = await importClassroom({ api: googleApi("a", classroom()), store, writes: failing, now: NOW });

    expect(run).toMatchObject({ ok: true, summary: { created: 0, errors: ["CS2233: Data Structures: Assignment 1: A title is at most 200 characters."] } });
  });

  test("when Classroom won't list the courses, nothing is written and it says why", async () => {
    const { state, store, writes } = memory();
    const fetchFn = fakeFetch(() => jsonResponse({ error: { code: 403, message: "No", status: "PERMISSION_DENIED" } }, 403));

    expect(await importClassroom({ api: googleApi("a", fetchFn), store, writes, now: NOW })).toEqual({
      ok: false,
      error: "Listing your Classroom courses: Google refused: IITH's settings may not allow this.",
    });
    expect(state.saved).toHaveLength(0);
  });
});
