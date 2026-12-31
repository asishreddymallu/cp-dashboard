import { describe, expect, it } from "vitest";
import { jsonResponse } from "@/test/fake-fetch";
import { on, refused, sent, supabaseWith } from "@/test/supabase-fake";
import { createSupabasePlannerWrites, type CourseRow } from "./store";

const ROW: CourseRow = {
  code: "CS2233",
  name: "Data Structures",
  short_name: "DS",
  credits: 3,
  professor: null,
  colour: "blue",
  slot: null,
  segment_from: null,
  segment_to: null,
  room: null,
};

describe("the Planner's writes", () => {
  it("inserts a course and answers with its id", async () => {
    const { supabase, fake } = supabaseWith(on("POST", "pl_courses", () => jsonResponse({ id: "c1" }, 201)));

    const written = await createSupabasePlannerWrites(supabase).insertCourse(ROW);

    expect(written).toEqual({ ok: true, id: "c1" });
    expect(sent(fake, 0).body).toEqual(ROW);
  });

  it("names the constraint a refused write broke", async () => {
    const { supabase } = supabaseWith(
      on(
        "POST",
        "pl_courses",
        refused('duplicate key value violates unique constraint "pl_courses_short_name_active"', 409, "23505"),
      ),
    );

    expect(await createSupabasePlannerWrites(supabase).insertCourse(ROW)).toEqual({
      ok: false,
      error: 'duplicate key value violates unique constraint "pl_courses_short_name_active"',
      constraint: "pl_courses_short_name_active",
    });
  });

  it("updates a task by id, and says so when there's no such task", async () => {
    const { supabase, fake } = supabaseWith(on("PATCH", "pl_tasks", () => jsonResponse([])));

    const written = await createSupabasePlannerWrites(supabase).updateTask("t1", { status: "todo", done_at: null });

    expect(sent(fake, 0).params.get("id")).toBe("eq.t1");
    expect(written).toEqual({ ok: false, error: "It isn't there any more: reload the page.", constraint: null });
  });

  it("refuses to write without the server's secret key", async () => {
    expect(await createSupabasePlannerWrites(null).insertCourse(ROW)).toEqual({
      ok: false,
      error: "The server has no SUPABASE_SECRET_KEY, so nothing can be saved.",
      constraint: null,
    });
  });
});
