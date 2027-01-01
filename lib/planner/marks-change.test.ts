import { describe, expect, it } from "vitest";
import { jsonResponse } from "@/test/fake-fetch";
import { noContent, on, refused, sent, supabaseWith } from "@/test/supabase-fake";
import { deleteCourse, deleteMark, saveMark, type MarkChangeDeps, type MarkWrites } from "./marks-change";
import { createSupabaseMarkWrites } from "./marks-store";
import type { Written } from "./store";

const NOW = new Date("2027-02-25T06:30:00Z");
const ID = "11111111-1111-4111-8111-111111111111";
const COURSE = "22222222-2222-4222-8222-222222222222";
const TASK = "33333333-3333-4333-8333-333333333333";
const MARK = { id: null, courseId: COURSE, taskId: TASK, title: " Midsem ", score: 24.5, maxScore: 30, weight: 30 };

function fakeWrites(result: Written = { ok: true, id: ID }, holds = { marks: 0, tasks: 0 }) {
  const calls: unknown[][] = [];
  const record =
    (name: string) =>
    async (...args: unknown[]): Promise<Written> => {
      calls.push([name, ...args]);
      return result;
    };
  const writes: MarkWrites = {
    insertMark: record("insertMark"),
    updateMark: record("updateMark"),
    deleteMark: record("deleteMark"),
    courseHolds: async (courseId) => {
      calls.push(["courseHolds", courseId]);
      return { ok: true, ...holds };
    },
    deleteCourse: record("deleteCourse"),
  };
  return { calls, writes };
}

const deps = (writes: MarkWrites, isOwner = true): MarkChangeDeps => ({ isOwner: async () => isOwner, writes, now: () => NOW });

describe("saveMark", () => {
  it("adds a mark for a quiz or exam, and edits one", async () => {
    const { calls, writes } = fakeWrites();

    expect(await saveMark(MARK, deps(writes))).toEqual({ ok: true, id: ID });
    await saveMark({ ...MARK, id: ID, score: null }, deps(writes));

    expect(calls).toEqual([
      ["insertMark", { course_id: COURSE, task_id: TASK, title: "Midsem", score: 24.5, max_score: 30, weight: 30 }],
      ["updateMark", ID, { course_id: COURSE, task_id: TASK, title: "Midsem", score: null, max_score: 30, weight: 30, updated_at: NOW.toISOString() }],
    ]);
  });

  it.each([
    [{ maxScore: 0 }, "Give what it's out of, like 30."],
    [{ score: -1 }, "A score can't be below 0."],
    [{ weight: 120 }, "A weight is 0 to 100 per cent."],
    [{ title: "  " }, "Give it a title."],
  ])("refuses %j, before writing", async (change, error) => {
    const { calls, writes } = fakeWrites();

    expect(await saveMark({ ...MARK, ...change }, deps(writes))).toEqual({ ok: false, error });
    expect(calls).toEqual([]);
  });

  it("turns away someone who isn't the owner", async () => {
    const { calls, writes } = fakeWrites();

    expect(await saveMark(MARK, deps(writes, false))).toEqual({ ok: false, error: "You're signed out. Sign in again to change your planner." });
    expect(calls).toEqual([]);
  });

  it("says in words when the quiz already has a mark", async () => {
    const { writes } = fakeWrites({ ok: false, error: "duplicate key", constraint: "pl_marks_task_id_key" });

    expect(await saveMark(MARK, deps(writes))).toEqual({ ok: false, error: "That quiz or exam already has a mark: reload the page." });
  });
});

describe("deleteMark", () => {
  it("deletes a mark", async () => {
    const { calls, writes } = fakeWrites();

    expect(await deleteMark({ id: ID }, deps(writes))).toEqual({ ok: true, id: ID });
    expect(calls).toEqual([["deleteMark", ID]]);
  });
});

describe("deleteCourse", () => {
  it("deletes a course nothing hangs off", async () => {
    const { calls, writes } = fakeWrites();

    expect(await deleteCourse({ id: COURSE }, deps(writes))).toEqual({ ok: true, id: ID });
    expect(calls).toEqual([
      ["courseHolds", COURSE],
      ["deleteCourse", COURSE],
    ]);
  });

  it("explains that a course with marks needs them deleted first, and deletes nothing", async () => {
    const { calls, writes } = fakeWrites({ ok: true, id: ID }, { marks: 2, tasks: 3 });

    expect(await deleteCourse({ id: COURSE }, deps(writes))).toEqual({ ok: false, error: "This course has marks: delete them first." });
    expect(calls).toEqual([["courseHolds", COURSE]]);
  });

  it("explains that a course with tasks keeps them by being archived", async () => {
    const { writes } = fakeWrites({ ok: true, id: ID }, { marks: 0, tasks: 1 });

    expect(await deleteCourse({ id: COURSE }, deps(writes))).toEqual({
      ok: false,
      error: "This course has tasks: delete them first, or archive the course to keep them.",
    });
  });

  it("explains a mark added in between, which the database refuses", async () => {
    const { writes } = fakeWrites({ ok: false, error: "violates foreign key", constraint: "pl_marks_course_id_fkey" });

    expect(await deleteCourse({ id: COURSE }, deps(writes))).toEqual({ ok: false, error: "This course has marks: delete them first." });
  });
});

describe("createSupabaseMarkWrites", () => {
  it("inserts, updates and deletes marks", async () => {
    const { supabase, fake } = supabaseWith(
      on("POST", "pl_marks", () => jsonResponse({ id: ID }, 201)),
      on("PATCH", "pl_marks", () => jsonResponse([{ id: ID }])),
      on("DELETE", "pl_marks", () => jsonResponse([{ id: ID }])),
    );
    const writes = createSupabaseMarkWrites(supabase);
    const row = { course_id: COURSE, task_id: null, title: "Attendance", score: 5, max_score: 5, weight: 5 };

    expect(await writes.insertMark(row)).toEqual({ ok: true, id: ID });
    expect(await writes.updateMark(ID, { ...row, updated_at: NOW.toISOString() })).toEqual({ ok: true, id: ID });
    expect(await writes.deleteMark(ID)).toEqual({ ok: true, id: ID });
    expect(sent(fake, 2).params.get("id")).toBe(`eq.${ID}`);
  });

  it("counts a course's marks and live tasks, and deletes it with its deleted tasks", async () => {
    const counted = (count: number) => () => new Response(null, { status: 200, headers: { "content-range": `*/${count}` } });
    const { supabase, fake } = supabaseWith(
      on("HEAD", "pl_marks", counted(0)),
      on("HEAD", "pl_tasks", counted(2)),
      on("DELETE", "pl_tasks", noContent),
      on("DELETE", "pl_courses", () => jsonResponse([{ id: COURSE }])),
    );
    const writes = createSupabaseMarkWrites(supabase);

    expect(await writes.courseHolds(COURSE)).toEqual({ ok: true, marks: 0, tasks: 2 });
    expect(await writes.deleteCourse(COURSE)).toEqual({ ok: true, id: COURSE });
    const purge = fake.calls.map((_, index) => sent(fake, index)).find((request) => request.method === "DELETE" && request.table === "pl_tasks");
    expect(purge?.params.get("deleted_at")).toBe("not.is.null");
    expect(purge?.params.get("course_id")).toBe(`eq.${COURSE}`);
  });

  it("says the database's reason, and that there's no secret key when there isn't one", async () => {
    const { supabase } = supabaseWith(on("POST", "pl_marks", refused("permission denied for table pl_marks")));

    expect(await createSupabaseMarkWrites(supabase).insertMark({ course_id: COURSE, task_id: null, title: "x", score: null, max_score: 1, weight: null })).toMatchObject({
      ok: false,
      error: "permission denied for table pl_marks",
    });
    expect(await createSupabaseMarkWrites(null).courseHolds(COURSE)).toEqual({
      ok: false,
      error: "The server has no SUPABASE_SECRET_KEY, so nothing can be saved.",
    });
  });
});
