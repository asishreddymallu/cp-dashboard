import type { PGlite, Transaction } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asRole, countAs, createTestDatabase } from "./pglite";

/*
 * Fitness: exercises, the workouts of your weekly split and their targets,
 * the week itself, and the sessions and sets you log. Access is every
 * module's: signed out nothing, the owner reads, and only the server's
 * secret key (service_role) writes.
 */

const OWNER = "6f1c2a9e-4b7d-4c3e-9a1f-0d2e3c4b5a61";
const STRANGER = "0b9e8d7c-6a5f-4e3d-8c2b-1a0f9e8d7c6b";
const BENCH = "11111111-1111-4111-8111-111111111111";
const OHP = "22222222-2222-4222-8222-222222222222";
const PUSH = "33333333-3333-4333-8333-333333333333";
const LEGS = "44444444-4444-4444-8444-444444444444";
const SESSION = "55555555-5555-4555-8555-555555555555";
const SQUAT = "66666666-6666-4666-8666-666666666666";
const TABLES = [
  ["ft_exercises", 2],
  ["ft_workouts", 1],
  ["ft_workout_exercises", 2],
  ["ft_split_days", 2],
  ["ft_sessions", 1],
  ["ft_sets", 2],
] as const;

let db: PGlite;
/** Each table's rows once the migrations ran, before the test's own rows. */
let rowsAtStart: Record<string, number>;

beforeAll(async () => {
  db = await createTestDatabase();
  rowsAtStart = await countAll();
  await db.exec(`
    insert into public.app_owner (user_id) values ('${OWNER}');
    insert into public.ft_exercises (id, name) values ('${BENCH}', 'Bench press'), ('${OHP}', 'Overhead press');
    insert into public.ft_workouts (id, name) values ('${PUSH}', 'Push');
    insert into public.ft_workout_exercises
      (workout_id, exercise_id, position, target_sets, target_reps_low, target_reps_high, target_weight_kg, rest_seconds)
    values ('${PUSH}', '${BENCH}', 1, 4, 8, 10, 60, 120), ('${PUSH}', '${OHP}', 2, 3, 8, null, null, 90);
    -- Push on Monday at 18:00 and on Thursday at no set time.
    insert into public.ft_split_days (weekday, workout_id, usual_time) values (1, '${PUSH}', '18:00'), (4, '${PUSH}', null);
    insert into public.ft_sessions (id, day, workout_id, status, finished_at)
    values ('${SESSION}', '2027-01-04', '${PUSH}', 'done', '2027-01-04T13:30:00Z');
    insert into public.ft_sets (session_id, exercise_id, set_number, reps, weight_kg)
    values ('${SESSION}', '${BENCH}', 1, 10, 60), ('${SESSION}', '${BENCH}', 2, 8, 62.5);
  `);
}, 30_000);

async function countAll(): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const [table] of TABLES) {
    const { rows } = await db.query<{ n: number }>(`select count(*)::int as n from public.${table}`);
    counts[table] = rows[0]?.n ?? -1;
  }
  return counts;
}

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

const workoutExercise = (values: string) =>
  `insert into public.ft_workout_exercises (workout_id, exercise_id, position, target_sets, target_reps_low, target_reps_high, target_weight_kg, rest_seconds) values ${values}`;
const session = (values: string) => `insert into public.ft_sessions (day, workout_id, status, finished_at) values ${values}`;
const set = (values: string) => `insert into public.ft_sets (session_id, exercise_id, set_number, reps, weight_kg) values ${values}`;
const LEGS_WORKOUT = `insert into public.ft_workouts (id, name) values ('${LEGS}', 'Legs')`;

describe("who reads and writes the fitness tables", () => {
  it.each(TABLES)("signed out (anon): %s is refused", async (table) => {
    await expect(countAs(db, "anon", null, table)).rejects.toThrow(/permission denied/);
  });

  it.each(TABLES)("signed in, not the owner: %s shows no rows", async (table) => {
    expect(await countAs(db, "authenticated", STRANGER, table)).toBe(0);
  });

  it.each(TABLES)("signed in as the owner: %s shows its %i rows", async (table, rows) => {
    expect(await countAs(db, "authenticated", OWNER, table)).toBe(rows);
  });

  it.each(TABLES)("the owner can't insert, update or delete %s", async (table) => {
    for (const statement of [
      `insert into public.${table} default values`,
      `update public.${table} set updated_at = now()`,
      `delete from public.${table}`,
    ]) {
      await expect(asRole(db, "authenticated", OWNER, (tx) => tx.exec(statement))).rejects.toThrow(/permission denied/);
    }
  });

  it("lets the secret key (service_role) write all six", async () => {
    const counts = await asServer(async (tx) => {
      await tx.exec(`
        insert into public.ft_exercises (id, name) values ('${SQUAT}', 'Squat');
        ${LEGS_WORKOUT};
        ${workoutExercise(`('${LEGS}', '${SQUAT}', 1, 5, 5, null, 100, 180)`)};
        insert into public.ft_split_days (weekday, workout_id) values (3, '${LEGS}');
        ${session(`('2027-01-06', '${LEGS}', 'open', null)`)};
        ${set(`((select id from public.ft_sessions where workout_id = '${LEGS}'), '${SQUAT}', 1, 5, 100)`)};
      `);
      const { rows } = await tx.query<Record<string, number>>(`
        select ${TABLES.map(([table]) => `(select count(*)::int from public.${table}) as ${table}`).join(", ")}
      `);
      return rows[0];
    });
    expect(counts).toEqual({
      ft_exercises: 3,
      ft_workouts: 2,
      ft_workout_exercises: 3,
      ft_split_days: 3,
      ft_sessions: 2,
      ft_sets: 3,
    });
  });

  it("has row-level security on the six tables, each with the owner's read policy", async () => {
    const { rows } = await db.query<{ relname: string; rls: boolean; policies: number }>(`
      select c.relname, c.relrowsecurity as rls,
             (select count(*)::int from pg_policies p where p.tablename = c.relname) as policies
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'ft\\_%'
      order by c.relname
    `);
    expect(rows).toEqual(
      TABLES.map(([table]) => table)
        .toSorted()
        .map((relname) => ({ relname, rls: true, policies: 1 })),
    );
  });
});

describe("the fitness tables to start with", () => {
  it("are empty: nothing is planned or logged until you add it", () => {
    expect(rowsAtStart).toEqual(Object.fromEntries(TABLES.map(([table]) => [table, 0])));
  });
});

describe("what exercises and workouts accept", () => {
  it.each([
    ["an exercise named like an active one, in another case", "insert into public.ft_exercises (name) values ('bench PRESS')", /ft_exercises_name_active/],
    ["an exercise with no name", "insert into public.ft_exercises (name) values ('')", /ft_exercises_name_check/],
    ["an exercise name over 60 characters", `insert into public.ft_exercises (name) values ('${"x".repeat(61)}')`, /ft_exercises_name_check/],
    ["a workout named like an active one", "insert into public.ft_workouts (name) values ('PUSH')", /ft_workouts_name_active/],
    ["a workout name over 40 characters", `insert into public.ft_workouts (name) values ('${"x".repeat(41)}')`, /ft_workouts_name_check/],
  ])("refuses %s", async (_, sql, reason) => {
    expect(await refusal(sql)).toMatch(reason);
  });

  it("lets a new exercise or workout take the name of an archived one", async () => {
    const sql = `
      update public.ft_exercises set archived_at = now() where id = '${BENCH}';
      update public.ft_workouts set archived_at = now() where id = '${PUSH}';
      insert into public.ft_exercises (name) values ('Bench press');
      insert into public.ft_workouts (name) values ('Push');
    `;
    expect(await refusal(sql)).toBeNull();
  });
});

describe("what a workout's exercises accept", () => {
  it("takes a fixed count with no weight, resting 90 seconds unless told otherwise", async () => {
    const row = await asServer(async (tx) => {
      await tx.exec(
        `insert into public.ft_workout_exercises (workout_id, exercise_id, position, target_sets, target_reps_low) values ('${PUSH}', '${OHP}', 3, 2, 12)`,
      );
      const { rows } = await tx.query<{ high: number | null; kg: string | null; rest: number }>(
        `select target_reps_high as high, target_weight_kg as kg, rest_seconds as rest from public.ft_workout_exercises where position = 3`,
      );
      return rows[0];
    });
    expect(row).toEqual({ high: null, kg: null, rest: 90 });
  });

  it.each([
    ["0 sets", `('${PUSH}', '${OHP}', 3, 0, 8, null, null, 90)`, /ft_workout_exercises_target_sets_check/],
    ["11 sets", `('${PUSH}', '${OHP}', 3, 11, 8, null, null, 90)`, /ft_workout_exercises_target_sets_check/],
    ["0 reps", `('${PUSH}', '${OHP}', 3, 3, 0, null, null, 90)`, /ft_workout_exercises_target_reps_low_check/],
    ["a range that ends where it starts", `('${PUSH}', '${OHP}', 3, 3, 8, 8, null, 90)`, /ft_workout_exercises_reps_range/],
    ["a range that ends below where it starts", `('${PUSH}', '${OHP}', 3, 3, 12, 8, null, 90)`, /ft_workout_exercises_reps_range/],
    ["a range past 100 reps", `('${PUSH}', '${OHP}', 3, 3, 8, 101, null, 90)`, /ft_workout_exercises_target_reps_high_check/],
    ["a weight of 0", `('${PUSH}', '${OHP}', 3, 3, 8, null, 0, 90)`, /ft_workout_exercises_target_weight_kg_check/],
    ["a weight over 1000 kg", `('${PUSH}', '${OHP}', 3, 3, 8, null, 1000.5, 90)`, /ft_workout_exercises_target_weight_kg_check/],
    ["rest under 15 seconds", `('${PUSH}', '${OHP}', 3, 3, 8, null, null, 14)`, /ft_workout_exercises_rest_seconds_check/],
    ["rest over 10 minutes", `('${PUSH}', '${OHP}', 3, 3, 8, null, null, 601)`, /ft_workout_exercises_rest_seconds_check/],
    ["a position of 0", `('${PUSH}', '${OHP}', 0, 3, 8, null, null, 90)`, /ft_workout_exercises_position_check/],
  ])("refuses %s", async (_, values, reason) => {
    expect(await refusal(workoutExercise(values))).toMatch(reason);
  });

  it("deletes a workout's exercises with it, and keeps the exercises themselves", async () => {
    const left = await asServer(async (tx) => {
      await tx.exec(`
        insert into public.ft_exercises (id, name) values ('${SQUAT}', 'Squat');
        ${LEGS_WORKOUT};
        ${workoutExercise(`('${LEGS}', '${SQUAT}', 1, 5, 5, null, 100, 180)`)};
        delete from public.ft_workouts where id = '${LEGS}';
      `);
      const { rows } = await tx.query<{ rows: number; squat: number }>(`
        select (select count(*)::int from public.ft_workout_exercises) as rows,
               (select count(*)::int from public.ft_exercises where id = '${SQUAT}') as squat
      `);
      return rows[0];
    });
    expect(left).toEqual({ rows: 2, squat: 1 });
  });

  it("won't delete an exercise that's in a workout", async () => {
    expect(await refusal(`delete from public.ft_exercises where id = '${OHP}'`)).toMatch(/ft_workout_exercises_exercise_id_fkey/);
  });
});

describe("what the week accepts", () => {
  it("takes a workout on another day with a usual time, as India clock time", async () => {
    const time = await asServer(async (tx) => {
      await tx.exec(`insert into public.ft_split_days (weekday, workout_id, usual_time) values (7, '${PUSH}', '07:15')`);
      const { rows } = await tx.query<{ usual_time: string }>("select usual_time::text from public.ft_split_days where weekday = 7");
      return rows[0]?.usual_time;
    });
    expect(time).toBe("07:15:00");
  });

  it.each([
    ["a weekday 0", `insert into public.ft_split_days (weekday, workout_id) values (0, '${PUSH}')`, /ft_split_days_weekday_check/],
    ["a weekday 8", `insert into public.ft_split_days (weekday, workout_id) values (8, '${PUSH}')`, /ft_split_days_weekday_check/],
    ["two workouts on one day", `insert into public.ft_split_days (weekday, workout_id) values (1, '${PUSH}')`, /ft_split_days_pkey/],
  ])("refuses %s", async (_, sql, reason) => {
    expect(await refusal(sql)).toMatch(reason);
  });

  it("won't delete a workout that's on the week", async () => {
    const sql = `
      ${LEGS_WORKOUT};
      insert into public.ft_split_days (weekday, workout_id) values (3, '${LEGS}');
      delete from public.ft_workouts where id = '${LEGS}';
    `;
    expect(await refusal(sql)).toMatch(/ft_split_days_workout_id_fkey/);
  });
});

describe("what sessions accept", () => {
  it("takes a second workout on the same day, open, and a skipped one with no finish", async () => {
    const sql = `
      ${LEGS_WORKOUT};
      ${session(`('2027-01-04', '${LEGS}', 'open', null), ('2027-01-07', '${PUSH}', 'skipped', null)`)};
    `;
    expect(await refusal(sql)).toBeNull();
  });

  it.each([
    ["the same workout twice on one day", `('2027-01-04', '${PUSH}', 'open', null)`, /ft_sessions_once_a_day/],
    ["a status that isn't open, done or skipped", `('2027-01-05', '${PUSH}', 'paused', null)`, /ft_sessions_status_check/],
    ["done with no finish time", `('2027-01-05', '${PUSH}', 'done', null)`, /ft_sessions_finished_when_done/],
    ["a finish time while open", `('2027-01-05', '${PUSH}', 'open', '2027-01-05T13:00:00Z')`, /ft_sessions_finished_when_done/],
  ])("refuses %s", async (_, values, reason) => {
    expect(await refusal(session(values))).toMatch(reason);
  });

  it("won't delete a workout with sessions", async () => {
    const sql = `
      ${LEGS_WORKOUT};
      ${session(`('2027-01-06', '${LEGS}', 'open', null)`)};
      delete from public.ft_workouts where id = '${LEGS}';
    `;
    expect(await refusal(sql)).toMatch(/ft_sessions_workout_id_fkey/);
  });
});

describe("what sets accept", () => {
  it("takes a bodyweight set, and set 1 of another exercise in the session", async () => {
    expect(await refusal(set(`('${SESSION}', '${OHP}', 1, 12, null)`))).toBeNull();
  });

  it.each([
    ["the same set logged twice", `('${SESSION}', '${BENCH}', 1, 10, 60)`, /ft_sets_once/],
    ["0 reps", `('${SESSION}', '${BENCH}', 3, 0, 60)`, /ft_sets_reps_check/],
    ["over 200 reps", `('${SESSION}', '${BENCH}', 3, 201, 60)`, /ft_sets_reps_check/],
    ["a weight of 0", `('${SESSION}', '${BENCH}', 3, 8, 0)`, /ft_sets_weight_kg_check/],
    ["a weight over 1000 kg", `('${SESSION}', '${BENCH}', 3, 8, 1000.5)`, /ft_sets_weight_kg_check/],
    ["a set 0", `('${SESSION}', '${BENCH}', 0, 8, 60)`, /ft_sets_set_number_check/],
    ["a set 31", `('${SESSION}', '${BENCH}', 31, 8, 60)`, /ft_sets_set_number_check/],
  ])("refuses %s", async (_, values, reason) => {
    expect(await refusal(set(values))).toMatch(reason);
  });

  it("deletes a session's sets with it", async () => {
    const left = await asServer(async (tx) => {
      await tx.exec(`delete from public.ft_sessions where id = '${SESSION}'`);
      return (await tx.query<{ n: number }>("select count(*)::int as n from public.ft_sets")).rows[0]?.n;
    });
    expect(left).toBe(0);
  });

  it("won't delete an exercise with logged sets", async () => {
    const sql = `
      insert into public.ft_exercises (id, name) values ('${SQUAT}', 'Squat');
      ${set(`('${SESSION}', '${SQUAT}', 1, 5, 100)`)};
      delete from public.ft_exercises where id = '${SQUAT}';
    `;
    expect(await refusal(sql)).toMatch(/ft_sets_exercise_id_fkey/);
  });
});
