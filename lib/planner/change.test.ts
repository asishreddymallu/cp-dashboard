import { describe, expect, it } from "vitest";
import {
  deleteTask,
  restoreTask,
  saveCourse,
  saveTask,
  setCourseArchived,
  setTaskStatus,
  type ChangeDeps,
} from "./change";
import type { PlannerWrites, Written } from "./store";

const NOW = new Date("2027-01-01T09:30:00Z");
const ID = "11111111-1111-4111-8111-111111111111";
const COURSE = "22222222-2222-4222-8222-222222222222";

/** Writes that record what they were asked and answer `result`. */
function fakeWrites(result: Written = { ok: true, id: ID }) {
  const calls: [string, ...unknown[]][] = [];
  const record =
    (name: string) =>
    async (...args: unknown[]): Promise<Written> => {
      calls.push([name, ...args]);
      return result;
    };
  const writes: PlannerWrites = {
    insertCourse: record("insertCourse"),
    updateCourse: record("updateCourse"),
    insertTask: record("insertTask"),
    updateTask: record("updateTask"),
  };
  return { calls, writes };
}

function deps(writes: PlannerWrites, isOwner = true): ChangeDeps {
  return { isOwner: async () => isOwner, writes, now: () => NOW };
}

const COURSE_INPUT = {
  id: null,
  code: "cs 2233",
  name: "  Data Structures ",
  shortName: "DS",
  credits: 3,
  professor: "",
  colour: "blue",
  slot: "a",
  segmentFrom: 1,
  segmentTo: 6,
  room: null,
};

const TASK_INPUT = {
  id: null,
  courseId: COURSE,
  kind: "assignment",
  title: " Assignment 3 ",
  due: { day: "2027-01-08", time: "23:59" },
  estimateMinutes: null,
  status: "todo",
  notes: null,
  source: "quick_add",
};

describe("who may change the planner", () => {
  it("turns away a visitor who isn't the owner, and writes nothing", async () => {
    const { calls, writes } = fakeWrites();

    expect(await saveTask(TASK_INPUT, deps(writes, false))).toEqual({
      ok: false,
      error: "You're signed out. Sign in again to change your planner.",
    });
    expect(calls).toEqual([]);
  });
});

describe("saveCourse", () => {
  it("adds a course, tidied: an upper-case code without spaces, and empty fields as none", async () => {
    const { calls, writes } = fakeWrites();

    expect(await saveCourse(COURSE_INPUT, deps(writes))).toEqual({ ok: true, id: ID });
    expect(calls).toEqual([
      [
        "insertCourse",
        {
          code: "CS2233",
          name: "Data Structures",
          short_name: "DS",
          credits: 3,
          professor: null,
          colour: "blue",
          slot: "A",
          segment_from: 1,
          segment_to: 6,
          room: null,
        },
      ],
    ]);
  });

  it("edits a course by id", async () => {
    const { calls, writes } = fakeWrites();

    await saveCourse({ ...COURSE_INPUT, id: ID }, deps(writes));

    expect(calls[0]?.[0]).toBe("updateCourse");
    expect(calls[0]?.[1]).toBe(ID);
    expect(calls[0]?.[2]).toMatchObject({ code: "CS2233", updated_at: NOW.toISOString() });
  });

  it.each([
    [{ shortName: "Lab" }, '"Lab" is a word quick add reads as a kind. Pick another short name.'],
    [{ shortName: "Sat" }, '"Sat" is a word quick add reads as a date. Pick another short name.'],
    [{ shortName: "D S" }, "A short name is a letter and up to 7 more letters or digits, like DS."],
    [{ code: "CS-2233" }, "A course code is 2 to 12 letters and digits, like CS2233."],
    [{ name: " " }, "Give the course a name."],
    [{ credits: 25 }, "Credits are a number from 0 to 20."],
    [{ segmentTo: null }, "Give both the first and the last segment, or neither."],
    [{ segmentFrom: 4, segmentTo: 3 }, "The first segment can't come after the last."],
    [{ colour: "magenta" }, "Pick one of the course colours."],
  ])("refuses %o: %s", async (change, error) => {
    const { calls, writes } = fakeWrites();

    expect(await saveCourse({ ...COURSE_INPUT, ...change }, deps(writes))).toEqual({ ok: false, error });
    expect(calls).toEqual([]);
  });

  it.each([
    ["pl_courses_short_name_active", "Another active course already has the short name DS."],
    ["pl_courses_code_key", "There's already a course with the code CS2233."],
  ])("explains a clash the database caught (%s)", async (constraint, error) => {
    const { writes } = fakeWrites({ ok: false, error: "duplicate key", constraint });

    expect(await saveCourse(COURSE_INPUT, deps(writes))).toEqual({ ok: false, error });
  });
});

describe("setCourseArchived", () => {
  it("archives a course now, and restores it", async () => {
    const { calls, writes } = fakeWrites();

    await setCourseArchived({ id: ID, archived: true }, deps(writes));
    await setCourseArchived({ id: ID, archived: false }, deps(writes));

    expect(calls).toEqual([
      ["updateCourse", ID, { archived_at: NOW.toISOString(), updated_at: NOW.toISOString() }],
      ["updateCourse", ID, { archived_at: null, updated_at: NOW.toISOString() }],
    ]);
  });

  it("says why a course can't come back while another has its short name", async () => {
    const { writes } = fakeWrites({ ok: false, error: "duplicate key", constraint: "pl_courses_short_name_active" });

    expect(await setCourseArchived({ id: ID, archived: false }, deps(writes))).toEqual({
      ok: false,
      error: "Another active course has this course's short name. Rename one of them first.",
    });
  });
});

describe("saveTask", () => {
  it("adds a deadline due at a time, India time", async () => {
    const { calls, writes } = fakeWrites();

    expect(await saveTask(TASK_INPUT, deps(writes))).toEqual({ ok: true, id: ID });
    expect(calls).toEqual([
      [
        "insertTask",
        {
          course_id: COURSE,
          kind: "assignment",
          title: "Assignment 3",
          due_at: "2027-01-08T18:29:00.000Z",
          due_all_day: false,
          estimate_minutes: null,
          status: "todo",
          done_at: null,
          notes: null,
          source: "quick_add",
          exam_part: null,
          room: null,
          syllabus: null,
        },
      ],
    ]);
  });

  it("saves an exam's part, room and syllabus, and clears them for a kind that has none", async () => {
    const { calls, writes } = fakeWrites();
    const exam = { ...TASK_INPUT, kind: "exam", title: "Midsem", examPart: "midsem", room: " LHC 1 ", syllabus: "Chapters 1 to 4" };

    await saveTask(exam, deps(writes));
    await saveTask({ ...exam, id: ID, kind: "quiz" }, deps(writes));
    await saveTask({ ...exam, id: ID, kind: "assignment" }, deps(writes));

    expect(calls[0]?.[1]).toMatchObject({ kind: "exam", exam_part: "midsem", room: "LHC 1", syllabus: "Chapters 1 to 4" });
    expect(calls[1]?.[2]).toMatchObject({ kind: "quiz", exam_part: null, room: "LHC 1", syllabus: "Chapters 1 to 4" });
    expect(calls[2]?.[2]).toMatchObject({ kind: "assignment", exam_part: null, room: null, syllabus: null });
  });

  it("refuses a part that isn't mid-sem or end-sem, and a room too long", async () => {
    const { writes } = fakeWrites();

    expect(await saveTask({ ...TASK_INPUT, kind: "exam", examPart: "final" }, deps(writes))).toEqual({ ok: false, error: "That isn't a part of the exams." });
    expect(await saveTask({ ...TASK_INPUT, kind: "exam", room: "x".repeat(41) }, deps(writes))).toEqual({ ok: false, error: "A room is at most 40 characters." });
  });

  it("makes a due date without a time the whole day, due 23:59", async () => {
    const { calls, writes } = fakeWrites();

    await saveTask({ ...TASK_INPUT, due: { day: "2027-01-12", time: null } }, deps(writes));

    expect(calls[0]?.[1]).toMatchObject({ due_at: "2027-01-12T18:29:00.000Z", due_all_day: true });
  });

  it("adds a to-do with no course or date, done now when it's saved as done", async () => {
    const { calls, writes } = fakeWrites();

    await saveTask(
      { ...TASK_INPUT, courseId: null, kind: "task", due: null, status: "done", estimateMinutes: 120 },
      deps(writes),
    );

    expect(calls[0]?.[1]).toMatchObject({ course_id: null, due_at: null, estimate_minutes: 120, done_at: NOW.toISOString() });
  });

  it("edits a task by id, keeping where it came from", async () => {
    const { calls, writes } = fakeWrites();

    await saveTask({ ...TASK_INPUT, id: ID, source: "manual" }, deps(writes));

    expect(calls[0]?.[0]).toBe("updateTask");
    expect(calls[0]?.[2]).not.toHaveProperty("source");
    expect(calls[0]?.[2]).toMatchObject({ updated_at: NOW.toISOString() });
  });

  it.each([
    [{ courseId: null }, "A deadline needs a course."],
    [{ due: null }, "A deadline needs a due date."],
    [{ title: "  " }, "Give it a title."],
    [{ due: { day: "2027-02-30", time: null } }, "That isn't a date."],
    [{ due: { day: "2027-01-08", time: "24:00" } }, "A time is hours and minutes, like 23:59."],
    [{ estimateMinutes: 0 }, "An estimate is 1 minute to a week."],
    [{ kind: "chore" }, "That isn't a kind of task."],
  ])("refuses %o: %s", async (change, error) => {
    const { calls, writes } = fakeWrites();

    expect(await saveTask({ ...TASK_INPUT, ...change }, deps(writes))).toEqual({ ok: false, error });
    expect(calls).toEqual([]);
  });

  it("says why when the database refuses", async () => {
    const { writes } = fakeWrites({ ok: false, error: "canceling statement due to statement timeout", constraint: null });

    expect(await saveTask(TASK_INPUT, deps(writes))).toEqual({
      ok: false,
      error: "Couldn't save it: canceling statement due to statement timeout",
    });
  });
});

describe("a task's status, deleting and restoring", () => {
  it("marks a task done now, and open again", async () => {
    const { calls, writes } = fakeWrites();

    await setTaskStatus({ id: ID, status: "done" }, deps(writes));
    await setTaskStatus({ id: ID, status: "doing" }, deps(writes));

    expect(calls).toEqual([
      ["updateTask", ID, { status: "done", done_at: NOW.toISOString(), updated_at: NOW.toISOString() }],
      ["updateTask", ID, { status: "doing", done_at: null, updated_at: NOW.toISOString() }],
    ]);
  });

  it("deletes a task, keeping it for Undo, and brings it back", async () => {
    const { calls, writes } = fakeWrites();

    await deleteTask({ id: ID }, deps(writes));
    await restoreTask({ id: ID }, deps(writes));

    expect(calls).toEqual([
      ["updateTask", ID, { deleted_at: NOW.toISOString(), updated_at: NOW.toISOString() }],
      ["updateTask", ID, { deleted_at: null, updated_at: NOW.toISOString() }],
    ]);
  });

  it("refuses an id that isn't one", async () => {
    const { calls, writes } = fakeWrites();

    expect(await deleteTask({ id: "t1" }, deps(writes))).toEqual({ ok: false, error: "That isn't a task here." });
    expect(calls).toEqual([]);
  });
});
