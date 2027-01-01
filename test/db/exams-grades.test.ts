import type { PGlite, Transaction } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asRole, countAs, createTestDatabase } from "./pglite";

/*
 * Exams and grades: an exam's part, room and syllabus on its pl_tasks row;
 * marks per course; and grade points, semesters and grades for the CGPA.
 * Access is every Planner table's: signed out nothing, the owner reads, and
 * only the server's secret key (service_role) writes.
 */

const OWNER = "6f1c2a9e-4b7d-4c3e-9a1f-0d2e3c4b5a61";
const STRANGER = "0b9e8d7c-6a5f-4e3d-8c2b-1a0f9e8d7c6b";
const PROB = "11111111-1111-4111-8111-111111111111";
const MIDSEM = "22222222-2222-4222-8222-222222222222";
const ASSIGNMENT = "33333333-3333-4333-8333-333333333333";
const SEM1 = "44444444-4444-4444-8444-444444444444";
const SEM2 = "55555555-5555-4555-8555-555555555555";
const READ_TABLES = [
  ["pl_marks", 1],
  ["pl_grade_points", 14],
  ["pl_semesters", 2],
  ["pl_grades", 1],
] as const;

let db: PGlite;

beforeAll(async () => {
  db = await createTestDatabase();
  await db.exec(`
    insert into public.app_owner (user_id) values ('${OWNER}');
    insert into public.pl_courses (id, code, name, short_name, credits, colour)
    values ('${PROB}', 'AI1110', 'Probability', 'Prob', 3, 'blue');
    insert into public.pl_tasks (id, course_id, kind, title, due_at, estimate_minutes, exam_part, room, syllabus)
    values ('${MIDSEM}', '${PROB}', 'exam', 'Midsem', '2027-02-24T03:30:00Z', 120, 'midsem', 'LHC 1', 'Chapters 1 to 4');
    insert into public.pl_tasks (id, course_id, kind, title, due_at)
    values ('${ASSIGNMENT}', '${PROB}', 'assignment', 'Assignment 1', '2027-01-15T18:29:00Z');
    insert into public.pl_marks (course_id, task_id, title, score, max_score, weight)
    values ('${PROB}', '${MIDSEM}', 'Midsem', 24.5, 30, 30);
    insert into public.pl_semesters (id, number, label) values ('${SEM1}', 1, 'Jul–Nov 2025'), ('${SEM2}', 2, 'Jan–Apr 2026');
    insert into public.pl_grades (semester_id, code, name, credits, letter)
    values ('${SEM1}', 'CS1010', 'Discrete Mathematics', 3, 'A-');
  `);
}, 30_000);

/** Runs `work` as the server's secret key, then undoes it, so each test starts clean. */
function asServer<T>(work: (tx: Transaction) => Promise<T>): Promise<T> {
  return asRole(db, "service_role", null, async (tx) => {
    const result = await work(tx);
    await tx.rollback();
    return result;
  });
}

/** The error's message when the server can't run `sql`, or null. */
function refusal(sql: string): Promise<string | null> {
  return asServer(async (tx) => {
    try {
      await tx.exec(sql);
      return null;
    } catch (error: unknown) {
      return error instanceof Error ? error.message : String(error);
    }
  });
}

const examTask = (kind: string, fields: string) =>
  `insert into public.pl_tasks (course_id, kind, title, due_at, exam_part, room, syllabus) values ('${PROB}', '${kind}', 'T', '2027-03-01T03:30:00Z', ${fields})`;
const mark = (values: string) => `insert into public.pl_marks (course_id, task_id, title, score, max_score, weight) values ${values}`;
const grade = (values: string) => `insert into public.pl_grades (semester_id, code, name, credits, letter) values ${values}`;

describe("who reads and writes marks, grade points, semesters and grades", () => {
  it.each(READ_TABLES)("signed out (anon): %s is refused", async (table) => {
    await expect(countAs(db, "anon", null, table)).rejects.toThrow(/permission denied/);
  });

  it.each(READ_TABLES)("signed in, not the owner: %s shows no rows", async (table) => {
    expect(await countAs(db, "authenticated", STRANGER, table)).toBe(0);
  });

  it.each(READ_TABLES)("signed in as the owner: %s shows its %i rows", async (table, rows) => {
    expect(await countAs(db, "authenticated", OWNER, table)).toBe(rows);
  });

  it.each(READ_TABLES)("the owner can't insert, update or delete %s", async (table) => {
    for (const statement of [
      `insert into public.${table} default values`,
      `update public.${table} set updated_at = now()`,
      `delete from public.${table}`,
    ]) {
      await expect(asRole(db, "authenticated", OWNER, (tx) => tx.exec(statement))).rejects.toThrow(/permission denied/);
    }
  });

  it("lets the secret key (service_role) write all four", async () => {
    const counts = await asServer(async (tx) => {
      await tx.exec(`
        ${mark(`('${PROB}', '${ASSIGNMENT}', 'Assignment 1', null, 10, 5)`)};
        update public.pl_grade_points set points = 9.5 where letter = 'A-';
        insert into public.pl_semesters (number, label) values (3, 'Jul–Nov 2026');
        ${grade(`('${SEM2}', 'MA1220', 'Calculus II', 1.5, 'B')`)};
      `);
      const { rows } = await tx.query<{ marks: number; points: string; grades: number }>(`
        select (select count(*)::int from public.pl_marks) as marks,
               (select points::text from public.pl_grade_points where letter = 'A-') as points,
               (select count(*)::int from public.pl_grades) as grades
      `);
      return rows[0];
    });
    expect(counts).toEqual({ marks: 2, points: "9.50", grades: 2 });
  });

  it("has row-level security on the four tables, each with the owner's read policy", async () => {
    const { rows } = await db.query<{ relname: string; rls: boolean; policies: number }>(`
      select c.relname, c.relrowsecurity as rls,
             (select count(*)::int from pg_policies p where p.tablename = c.relname) as policies
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname in ('pl_marks', 'pl_grade_points', 'pl_semesters', 'pl_grades')
      order by c.relname
    `);
    expect(rows).toEqual([
      { relname: "pl_grade_points", rls: true, policies: 1 },
      { relname: "pl_grades", rls: true, policies: 1 },
      { relname: "pl_marks", rls: true, policies: 1 },
      { relname: "pl_semesters", rls: true, policies: 1 },
    ]);
  });
});

describe("an exam's part, room and syllabus on pl_tasks", () => {
  it("are read by the owner with the task", async () => {
    const { rows } = await asRole(db, "authenticated", OWNER, (tx) =>
      tx.query<{ exam_part: string; room: string; syllabus: string }>(`select exam_part, room, syllabus from public.pl_tasks where id = '${MIDSEM}'`),
    );
    expect(rows).toEqual([{ exam_part: "midsem", room: "LHC 1", syllabus: "Chapters 1 to 4" }]);
  });

  it("take a quiz with a room and a syllabus, and an exam that's neither part", async () => {
    expect(await refusal(examTask("quiz", "null, 'A-LH2', 'Lectures 1 to 6'"))).toBeNull();
    expect(await refusal(examTask("exam", "null, null, null"))).toBeNull();
    expect(await refusal(examTask("exam", "'endsem', null, null"))).toBeNull();
  });

  it.each([
    ["a part on a quiz", examTask("quiz", "'midsem', null, null"), /pl_tasks_exam_part_on_exams/],
    ["a part that isn't mid-sem or end-sem", examTask("exam", "'final', null, null"), /pl_tasks_exam_part_check/],
    ["a room on an assignment", examTask("assignment", "null, 'LHC 1', null"), /pl_tasks_exam_fields_on_exams/],
    ["a syllabus on a lab", examTask("lab", "null, null, 'Lab 3'"), /pl_tasks_exam_fields_on_exams/],
    ["an empty room", examTask("exam", "null, '', null"), /pl_tasks_room_check/],
    ["a room over 40 characters", examTask("exam", `null, '${"x".repeat(41)}', null`), /pl_tasks_room_check/],
    ["a syllabus over 2,000 characters", examTask("exam", `null, null, '${"x".repeat(2001)}'`), /pl_tasks_syllabus_check/],
  ])("refuses %s", async (_, sql, reason) => {
    expect(await refusal(sql)).toMatch(reason);
  });

  it("are refused when a task becomes another kind and keeps them, so the server clears them", async () => {
    // It breaks both checks; Postgres names whichever it tries first.
    expect(await refusal(`update public.pl_tasks set kind = 'assignment' where id = '${MIDSEM}'`)).toMatch(
      /pl_tasks_exam_(part|fields)_on_exams/,
    );
    expect(
      await refusal(`update public.pl_tasks set kind = 'assignment', exam_part = null, room = null, syllabus = null where id = '${MIDSEM}'`),
    ).toBeNull();
  });
});

describe("what pl_marks accepts", () => {
  it("takes a mark with no task, not marked yet, with a weight of 0", async () => {
    expect(await refusal(mark(`('${PROB}', null, 'Practice quiz', null, 10, 0)`))).toBeNull();
  });

  it("takes bonus marks past the maximum", async () => {
    expect(await refusal(mark(`('${PROB}', null, 'Bonus', 12, 10, 5)`))).toBeNull();
  });

  it.each([
    ["a negative score", `('${PROB}', null, 'Quiz', -1, 10, 5)`, /pl_marks_score_check/],
    ["a maximum of 0", `('${PROB}', null, 'Quiz', 1, 0, 5)`, /pl_marks_max_score_check/],
    ["a weight over 100", `('${PROB}', null, 'Quiz', 1, 10, 100.5)`, /pl_marks_weight_check/],
    ["a second mark for one task", `('${PROB}', '${MIDSEM}', 'Midsem again', 1, 30, 30)`, /pl_marks_task_id_key/],
    ["an empty title", `('${PROB}', null, '', 1, 10, 5)`, /pl_marks_title_check/],
  ])("refuses %s", async (_, values, reason) => {
    expect(await refusal(mark(values))).toMatch(reason);
  });

  it("keeps a mark when its task is deleted for good, without the task", async () => {
    const left = await asServer(async (tx) => {
      await tx.exec(`delete from public.pl_tasks where id = '${MIDSEM}'`);
      return (await tx.query<{ title: string; task_id: string | null }>("select title, task_id from public.pl_marks")).rows;
    });
    expect(left).toEqual([{ title: "Midsem", task_id: null }]);
  });

  it("won't let a course with marks be deleted", async () => {
    const sql = `
      insert into public.pl_courses (id, code, name, short_name, colour) values ('66666666-6666-4666-8666-666666666666', 'MA2120', 'Maths', 'Ma', 'red');
      ${mark(`('66666666-6666-4666-8666-666666666666', null, 'Quiz 1', 8, 10, 10)`)};
      delete from public.pl_courses where code = 'MA2120';
    `;
    expect(await refusal(sql)).toMatch(/pl_marks_course_id_fkey/);
  });
});

describe("the grade points to start with", () => {
  it("are IITH's: A+ and A 10 down to D 4, F and FR 0, and S, U, AU and I not counted", async () => {
    const { rows } = await db.query<{ letter: string; points: string | null }>(
      "select letter, points::text from public.pl_grade_points order by position",
    );
    expect(rows.map((row) => [row.letter, row.points === null ? null : Number(row.points)])).toEqual([
      ["A+", 10],
      ["A", 10],
      ["A-", 9],
      ["B", 8],
      ["B-", 7],
      ["C", 6],
      ["C-", 5],
      ["D", 4],
      ["F", 0],
      ["FR", 0],
      ["S", null],
      ["U", null],
      ["AU", null],
      ["I", null],
    ]);
  });

  it.each([
    ["points over 10", "update public.pl_grade_points set points = 10.5 where letter = 'A+'", /pl_grade_points_points_check/],
    ["a lower-case letter", "insert into public.pl_grade_points (letter, points, position) values ('a+', 10, 20)", /pl_grade_points_letter_check/],
    ["two letters in one place", "insert into public.pl_grade_points (letter, points, position) values ('E', 2, 1)", /pl_grade_points_position_key/],
  ])("refuse %s", async (_, sql, reason) => {
    expect(await refusal(sql)).toMatch(reason);
  });
});

describe("what semesters and grades accept", () => {
  it("takes a course taken again in a later semester, and fractional credits", async () => {
    expect(await refusal(grade(`('${SEM2}', 'CS1010', 'Discrete Mathematics', 3, 'A'), ('${SEM2}', 'ID1054', 'Digital Fabrication', 1.5, 'S')`))).toBeNull();
  });

  it.each([
    ["a course twice in one semester", `('${SEM1}', 'CS1010', 'Again', 3, 'B')`, /pl_grades_once_a_semester/],
    ["a letter that isn't on the scale", `('${SEM1}', 'EE1010', 'Circuits', 3, 'E')`, /pl_grades_letter_fkey/],
    ["0 credits", `('${SEM1}', 'EE1010', 'Circuits', 0, 'B')`, /pl_grades_credits_check/],
    ["a lower-case code", `('${SEM1}', 'ee1010', 'Circuits', 3, 'B')`, /pl_grades_code_check/],
  ])("refuses %s", async (_, values, reason) => {
    expect(await refusal(grade(values))).toMatch(reason);
  });

  it.each([
    ["a semester 0", "insert into public.pl_semesters (number) values (0)", /pl_semesters_number_check/],
    ["a semester number twice", "insert into public.pl_semesters (number) values (1)", /pl_semesters_number_key/],
  ])("refuses %s", async (_, sql, reason) => {
    expect(await refusal(sql)).toMatch(reason);
  });

  it("deletes a semester's grades with it", async () => {
    const left = await asServer(async (tx) => {
      await tx.exec(`delete from public.pl_semesters where id = '${SEM1}'`);
      return (await tx.query<{ n: number }>("select count(*)::int as n from public.pl_grades")).rows[0]?.n;
    });
    expect(left).toBe(0);
  });
});
