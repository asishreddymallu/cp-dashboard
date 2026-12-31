import type { PGlite, Transaction } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asRole, countAs, createTestDatabase } from "./pglite";

/*
 * Planner part 1: pl_courses, and pl_tasks, which holds both deadlines
 * (assignment, quiz, lab, project, exam) and to-dos (task). Access is the
 * cp_ tables': signed out nothing, the owner reads, and only the server's
 * secret key (service_role) writes.
 */

const OWNER = "6f1c2a9e-4b7d-4c3e-9a1f-0d2e3c4b5a61";
const STRANGER = "0b9e8d7c-6a5f-4e3d-8c2b-1a0f9e8d7c6b";
const DS = "11111111-1111-4111-8111-111111111111";
const PL_TABLES = ["pl_courses", "pl_tasks"] as const;

let db: PGlite;

beforeAll(async () => {
  db = await createTestDatabase();
  await db.exec(`
    insert into public.app_owner (user_id) values ('${OWNER}');
    insert into public.pl_courses (id, code, name, short_name, credits, colour)
    values ('${DS}', 'CS2233', 'Data Structures', 'DS', 3, 'blue');
    insert into public.pl_tasks (course_id, kind, title, due_at)
    values ('${DS}', 'assignment', 'Assignment 3', '2027-01-08T18:29:00Z');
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

/** Whether the server can run `sql`: the error's message when the database refuses it. */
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

const course = (values: string) =>
  `insert into public.pl_courses (code, name, short_name, colour, segment_from, segment_to, archived_at) values ${values}`;
const task = (values: string) =>
  `insert into public.pl_tasks (course_id, kind, title, due_at, due_all_day, status, done_at) values ${values}`;

describe("who reads and writes the Planner tables", () => {
  it.each(PL_TABLES)("signed out (anon): %s is refused", async (table) => {
    await expect(countAs(db, "anon", null, table)).rejects.toThrow(/permission denied/);
  });

  it.each(PL_TABLES)("signed in, not the owner: %s shows no rows", async (table) => {
    expect(await countAs(db, "authenticated", STRANGER, table)).toBe(0);
  });

  it.each(PL_TABLES)("signed in as the owner: %s shows the rows", async (table) => {
    expect(await countAs(db, "authenticated", OWNER, table)).toBe(1);
  });

  it.each(PL_TABLES)("the owner can't insert, update or delete %s", async (table) => {
    for (const statement of [
      `insert into public.${table} default values`,
      `update public.${table} set updated_at = now()`,
      `delete from public.${table}`,
    ]) {
      await expect(asRole(db, "authenticated", OWNER, (tx) => tx.exec(statement))).rejects.toThrow(
        /permission denied/,
      );
    }
  });

  it("lets the secret key (service_role) write both", async () => {
    const titles = await asServer(async (tx) => {
      await tx.exec(`
        ${course("('MA1110', 'Calculus', 'Calc', 'green', null, null, null)")};
        ${task("(null, 'task', 'Finish portfolio hero', null, false, 'todo', null)")};
        update public.pl_tasks set status = 'done', done_at = now() where title = 'Assignment 3';
      `);
      const { rows } = await tx.query<{ title: string }>("select title from public.pl_tasks order by title");
      return rows.map((row) => row.title);
    });
    expect(titles).toEqual(["Assignment 3", "Finish portfolio hero"]);
  });
});

describe("what pl_courses accepts", () => {
  it("takes a course with only its code, name, short name and colour", async () => {
    expect(await refusal(course("('EE1010', 'Circuits', 'EC', 'violet', null, null, null)"))).toBeNull();
  });

  it("keeps short names unique among active courses, in any case", async () => {
    expect(await refusal(course("('CS3000', 'Distributed Systems', 'ds', 'red', null, null, null)"))).toMatch(
      /pl_courses_short_name_active/,
    );
  });

  it("frees an archived course's short name for a new course", async () => {
    const sql = `
      update public.pl_courses set archived_at = now() where code = 'CS2233';
      ${course("('CS3000', 'Distributed Systems', 'DS', 'red', null, null, null)")};
    `;
    expect(await refusal(sql)).toBeNull();
  });

  it.each([
    ["a code twice", "('CS2233', 'Again', 'Again', 'red', null, null, null)", /pl_courses_code_key/],
    ["a lower-case code", "('cs1010', 'Intro', 'Intro', 'red', null, null, null)", /pl_courses_code_check/],
    ["a short name with a space", "('CS1010', 'Intro', 'I P', 'red', null, null, null)", /pl_courses_short_name_check/],
    ["a colour outside the set", "('CS1010', 'Intro', 'IP', 'magenta', null, null, null)", /pl_courses_colour_check/],
    ["a first segment without a last", "('CS1010', 'Intro', 'IP', 'red', 1, null, null)", /pl_courses_segments_check/],
    ["segments the wrong way round", "('CS1010', 'Intro', 'IP', 'red', 4, 3, null)", /pl_courses_segments_check/],
    ["a segment past 6", "('CS1010', 'Intro', 'IP', 'red', 1, 7, null)", /pl_courses_segment_to_check/],
  ])("refuses %s", async (_, values, reason) => {
    expect(await refusal(course(values))).toMatch(reason);
  });
});

describe("what pl_tasks accepts", () => {
  it("takes a to-do with no course and no due date", async () => {
    expect(await refusal(task("(null, 'task', 'Buy a lab coat', null, false, 'todo', null)"))).toBeNull();
  });

  it("takes a deadline due on a day rather than at a time", async () => {
    expect(
      await refusal(task(`('${DS}', 'quiz', 'Quiz 2', '2027-01-12T18:29:00Z', true, 'todo', null)`)),
    ).toBeNull();
  });

  it.each([
    ["a deadline without a course", `(null, 'assignment', 'Assignment 4', '2027-01-15T18:29:00Z', false, 'todo', null)`],
    ["a deadline without a due time", `('${DS}', 'exam', 'Mid-sem', null, false, 'todo', null)`],
  ])("refuses %s", async (_, values) => {
    expect(await refusal(task(values))).toMatch(/pl_tasks_deadline_complete/);
  });

  it("refuses a whole-day due without a day", async () => {
    expect(await refusal(task("(null, 'task', 'Read', null, true, 'todo', null)"))).toMatch(/pl_tasks_all_day_has_day/);
  });

  it.each([
    ["done without when", "(null, 'task', 'Read', null, false, 'done', null)"],
    ["a done time on an open task", "(null, 'task', 'Read', null, false, 'doing', now())"],
  ])("refuses %s", async (_, values) => {
    expect(await refusal(task(values))).toMatch(/pl_tasks_done_when_done/);
  });

  it("refuses a kind or status it doesn't know, and an empty title", async () => {
    // With a course and a due time, so the kind is the only thing wrong.
    expect(await refusal(task(`('${DS}', 'chore', 'Read', '2027-01-08T18:29:00Z', false, 'todo', null)`))).toMatch(
      /pl_tasks_kind_check/,
    );
    expect(await refusal(task("(null, 'task', 'Read', null, false, 'blocked', null)"))).toMatch(/pl_tasks_status_check/);
    expect(await refusal(task("(null, 'task', '', null, false, 'todo', null)"))).toMatch(/pl_tasks_title_check/);
  });

  it("keeps a course that has tasks: archive it instead", async () => {
    expect(await refusal(`delete from public.pl_courses where id = '${DS}'`)).toMatch(/pl_tasks_course_id_fkey/);
  });
});
