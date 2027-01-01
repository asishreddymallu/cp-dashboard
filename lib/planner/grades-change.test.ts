import { describe, expect, it } from "vitest";
import { jsonResponse } from "@/test/fake-fetch";
import { on, refused, sent, supabaseWith } from "@/test/supabase-fake";
import { addPastedGrades, deleteGrade, deleteSemester, saveGrade, saveSemester, setGradePoints, type GradeChangeDeps, type GradeWrites } from "./grades-change";
import { loadGrades } from "./grades-load";
import { createSupabaseGradeWrites } from "./grades-store";
import type { Written } from "./store";

const NOW = new Date("2027-01-06T06:30:00Z");
const ID = "11111111-1111-4111-8111-111111111111";
const SEMESTER = "22222222-2222-4222-8222-222222222222";

function fakeWrites(result: Written = { ok: true, id: ID }) {
  const calls: unknown[][] = [];
  const record =
    (name: string) =>
    async (...args: unknown[]): Promise<Written> => {
      calls.push([name, ...args]);
      return result;
    };
  const writes: GradeWrites = {
    insertSemester: record("insertSemester"),
    updateSemester: record("updateSemester"),
    deleteSemester: record("deleteSemester"),
    insertGrade: record("insertGrade"),
    updateGrade: record("updateGrade"),
    deleteGrade: record("deleteGrade"),
    upsertGrades: record("upsertGrades"),
    setGradePoints: record("setGradePoints"),
  };
  return { calls, writes };
}
const deps = (writes: GradeWrites, isOwner = true): GradeChangeDeps => ({ isOwner: async () => isOwner, writes, now: () => NOW });

describe("saveSemester and deleteSemester", () => {
  it("adds a semester with its name, and says so when its number is taken", async () => {
    const { calls, writes } = fakeWrites();

    expect(await saveSemester({ id: null, number: 1, label: " Jul–Nov 2025 " }, deps(writes))).toEqual({ ok: true, id: ID });
    expect(calls).toEqual([["insertSemester", { number: 1, label: "Jul–Nov 2025" }]]);

    const taken = fakeWrites({ ok: false, error: "duplicate", constraint: "pl_semesters_number_key" });
    expect(await saveSemester({ id: null, number: 1, label: "" }, deps(taken.writes))).toEqual({ ok: false, error: "You have a semester 1 already." });
  });

  it("deletes one, and turns away someone who isn't the owner", async () => {
    const { calls, writes } = fakeWrites();

    expect(await deleteSemester({ id: SEMESTER }, deps(writes))).toEqual({ ok: true, id: ID });
    expect(await deleteSemester({ id: SEMESTER }, deps(writes, false))).toMatchObject({ ok: false });
    expect(calls).toEqual([["deleteSemester", SEMESTER]]);
  });
});

describe("saveGrade and deleteGrade", () => {
  const GRADE = { id: null, semesterId: SEMESTER, code: "cs 1010", name: " Discrete Mathematics ", credits: 3, letter: "a-", additional: false };

  it("adds a course's grade, code and letter tidied", async () => {
    const { calls, writes } = fakeWrites();

    await saveGrade(GRADE, deps(writes));
    await saveGrade({ ...GRADE, id: ID, additional: true }, deps(writes));
    await deleteGrade({ id: ID }, deps(writes));

    expect(calls).toEqual([
      ["insertGrade", { semester_id: SEMESTER, code: "CS1010", name: "Discrete Mathematics", credits: 3, letter: "A-", additional: false }],
      ["updateGrade", ID, { semester_id: SEMESTER, code: "CS1010", name: "Discrete Mathematics", credits: 3, letter: "A-", additional: true, updated_at: NOW.toISOString() }],
      ["deleteGrade", ID],
    ]);
  });

  it.each([
    [{ credits: 0 }, "Credits are more than 0, at most 20."],
    [{ code: "C#" }, "A code is letters and digits, like CS1010."],
    [{ name: "" }, "Give the course's name."],
  ])("refuses %j", async (change, error) => {
    const { writes } = fakeWrites();

    expect(await saveGrade({ ...GRADE, ...change }, deps(writes))).toEqual({ ok: false, error });
  });

  it("says in words when the course is in the semester already, or the grade isn't on the scale", async () => {
    const twice = fakeWrites({ ok: false, error: "duplicate", constraint: "pl_grades_once_a_semester" });
    const unknown = fakeWrites({ ok: false, error: "fk", constraint: "pl_grades_letter_fkey" });

    expect(await saveGrade(GRADE, deps(twice.writes))).toEqual({ ok: false, error: "That course is in this semester already." });
    expect(await saveGrade(GRADE, deps(unknown.writes))).toEqual({ ok: false, error: "That grade isn't on the scale: add it to Grade points first." });
  });
});

describe("addPastedGrades and setGradePoints", () => {
  it("adds a pasted semester's courses in one go", async () => {
    const { calls, writes } = fakeWrites();

    expect(await addPastedGrades({ semesterId: SEMESTER, rows: [{ code: "CS1010", name: "Discrete", credits: 3, letter: "A" }] }, deps(writes))).toEqual({
      ok: true,
      id: SEMESTER,
    });
    // No Additional: a course already there and marked Additional keeps it.
    expect(calls).toEqual([["upsertGrades", [{ semester_id: SEMESTER, code: "CS1010", name: "Discrete", credits: 3, letter: "A" }]]]);
    expect(await addPastedGrades({ semesterId: SEMESTER, rows: [] }, deps(writes))).toEqual({ ok: false, error: "There's nothing to add." });
  });

  it("sets a letter's points, or stops it counting", async () => {
    const { calls, writes } = fakeWrites({ ok: true, id: "A-" });

    expect(await setGradePoints({ letter: "A-", points: 9.5 }, deps(writes))).toEqual({ ok: true, id: "A-" });
    await setGradePoints({ letter: "S", points: null }, deps(writes));
    expect(await setGradePoints({ letter: "A", points: 11 }, deps(writes))).toEqual({ ok: false, error: "Points are 0 to 10." });
    expect(calls).toEqual([
      ["setGradePoints", "A-", 9.5, NOW.toISOString()],
      ["setGradePoints", "S", null, NOW.toISOString()],
    ]);
  });
});

describe("createSupabaseGradeWrites", () => {
  it("upserts pasted courses by semester and code, and sets points by letter", async () => {
    const { supabase, fake } = supabaseWith(
      on("POST", "pl_grades", () => jsonResponse([{ id: ID }], 201)),
      on("PATCH", "pl_grade_points", () => jsonResponse([{ letter: "A-" }])),
    );
    const writes = createSupabaseGradeWrites(supabase);

    expect(await writes.upsertGrades([{ semester_id: SEMESTER, code: "CS1010", name: "Discrete", credits: 3, letter: "A" }])).toEqual({ ok: true, id: ID });
    expect(sent(fake, 0).body).toEqual([{ semester_id: SEMESTER, code: "CS1010", name: "Discrete", credits: 3, letter: "A" }]);
    expect(sent(fake, 0).params.get("on_conflict")).toBe("semester_id,code");
    expect(await writes.setGradePoints("A-", 9, NOW.toISOString())).toEqual({ ok: true, id: "A-" });
    expect(sent(fake, 1).params.get("letter")).toBe("eq.A-");
    expect(sent(fake, 1).body).toEqual({ points: 9, updated_at: NOW.toISOString() });
  });

  it("says there's no secret key when there isn't one", async () => {
    expect(await createSupabaseGradeWrites(null).deleteGrade(ID)).toMatchObject({ ok: false, error: "The server has no SUPABASE_SECRET_KEY, so nothing can be saved." });
  });
});

describe("loadGrades", () => {
  it("reads the scale, the semesters and their grades, numbers as numbers", async () => {
    const { supabase } = supabaseWith(
      on("GET", "pl_grade_points", () => jsonResponse([{ letter: "A", points: "10.00", position: 2 }, { letter: "S", points: null, position: 11 }])),
      on("GET", "pl_semesters", () => jsonResponse([{ id: SEMESTER, number: 1, label: "Jul–Nov 2025" }])),
      on("GET", "pl_grades", () =>
        jsonResponse([{ id: ID, semester_id: SEMESTER, code: "CS1010", name: "Discrete", credits: "1.5", letter: "A", additional: false }]),
      ),
    );

    expect(await loadGrades(supabase)).toEqual({
      ok: true,
      scale: [
        { letter: "A", points: 10, position: 2 },
        { letter: "S", points: null, position: 11 },
      ],
      semesters: [{ id: SEMESTER, number: 1, label: "Jul–Nov 2025" }],
      grades: [{ id: ID, semesterId: SEMESTER, code: "CS1010", name: "Discrete", credits: 1.5, letter: "A", additional: false }],
    });
  });

  it("says why when Supabase refuses", async () => {
    const { supabase } = supabaseWith(
      on("GET", "pl_grade_points", refused("permission denied for table pl_grade_points")),
      on("GET", "pl_semesters", () => jsonResponse([])),
      on("GET", "pl_grades", () => jsonResponse([])),
    );

    expect(await loadGrades(supabase)).toEqual({ ok: false, error: "permission denied for table pl_grade_points" });
  });
});
