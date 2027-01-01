import type { PGlite, Transaction } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asRole, countAs, createTestDatabase } from "./pglite";

/*
 * Food: the meal plan by day of the week, usual meal times, your own daily
 * targets, and each India-time day's check of meals and targets. No calories,
 * no nutrition. Access is every module's: signed out nothing, the owner
 * reads, and only the server's secret key (service_role) writes.
 */

const OWNER = "6f1c2a9e-4b7d-4c3e-9a1f-0d2e3c4b5a61";
const STRANGER = "0b9e8d7c-6a5f-4e3d-8c2b-1a0f9e8d7c6b";
const WATER = "77777777-7777-4777-8777-777777777777";
const PROTEIN = "88888888-8888-4888-8888-888888888888";
/** Each table, its rows in the test, and a column to try updating. */
const TABLES = [
  ["fd_plan_meals", 2, "updated_at"],
  ["fd_meal_times", 1, "updated_at"],
  ["fd_targets", 2, "updated_at"],
  ["fd_meal_checks", 1, "checked_at"],
  ["fd_target_checks", 1, "checked_at"],
] as const;

let db: PGlite;
/** Each table's rows once the migrations ran, before the test's own rows. */
let rowsAtStart: Record<string, number>;

beforeAll(async () => {
  db = await createTestDatabase();
  rowsAtStart = await countAll();
  await db.exec(`
    insert into public.app_owner (user_id) values ('${OWNER}');
    -- Monday's breakfast and lunch; nothing else planned.
    insert into public.fd_plan_meals (weekday, meal, plan) values (1, 'breakfast', 'Poha and chai'), (1, 'lunch', 'Dal, rice and curd');
    insert into public.fd_meal_times (meal, usual_time) values ('breakfast', '08:00');
    insert into public.fd_targets (id, label, position) values ('${WATER}', '8 glasses of water', 1), ('${PROTEIN}', '100 g protein', 2);
    insert into public.fd_meal_checks (day, meal, status, plan) values ('2027-01-04', 'breakfast', 'done', 'Poha and chai');
    insert into public.fd_target_checks (day, target_id) values ('2027-01-04', '${WATER}');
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

const planMeal = (values: string) => `insert into public.fd_plan_meals (weekday, meal, plan) values ${values}`;
const target = (values: string) => `insert into public.fd_targets (label, position) values ${values}`;
const mealCheck = (values: string) => `insert into public.fd_meal_checks (day, meal, status, plan) values ${values}`;

describe("who reads and writes the food tables", () => {
  it.each(TABLES)("signed out (anon): %s is refused", async (table) => {
    await expect(countAs(db, "anon", null, table)).rejects.toThrow(/permission denied/);
  });

  it.each(TABLES)("signed in, not the owner: %s shows no rows", async (table) => {
    expect(await countAs(db, "authenticated", STRANGER, table)).toBe(0);
  });

  it.each(TABLES)("signed in as the owner: %s shows its %i rows", async (table, rows) => {
    expect(await countAs(db, "authenticated", OWNER, table)).toBe(rows);
  });

  it.each(TABLES)("the owner can't insert, update or delete %s", async (table, _, column) => {
    for (const statement of [
      `insert into public.${table} default values`,
      `update public.${table} set ${column} = now()`,
      `delete from public.${table}`,
    ]) {
      await expect(asRole(db, "authenticated", OWNER, (tx) => tx.exec(statement))).rejects.toThrow(/permission denied/);
    }
  });

  it("lets the secret key (service_role) write all five", async () => {
    const counts = await asServer(async (tx) => {
      await tx.exec(`
        ${planMeal("(2, 'dinner', 'Roti and sabzi')")};
        insert into public.fd_meal_times (meal, usual_time) values ('dinner', '20:30');
        ${target("('Walk 8,000 steps', 3)")};
        ${mealCheck("('2027-01-04', 'lunch', 'skipped', 'Dal, rice and curd')")};
        insert into public.fd_target_checks (day, target_id) values ('2027-01-04', '${PROTEIN}');
      `);
      const { rows } = await tx.query<Record<string, number>>(`
        select ${TABLES.map(([table]) => `(select count(*)::int from public.${table}) as ${table}`).join(", ")}
      `);
      return rows[0];
    });
    expect(counts).toEqual({ fd_plan_meals: 3, fd_meal_times: 2, fd_targets: 3, fd_meal_checks: 2, fd_target_checks: 2 });
  });

  it("has row-level security on the five tables, each with the owner's read policy", async () => {
    const { rows } = await db.query<{ relname: string; rls: boolean; policies: number }>(`
      select c.relname, c.relrowsecurity as rls,
             (select count(*)::int from pg_policies p where p.tablename = c.relname) as policies
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'fd\\_%'
      order by c.relname
    `);
    expect(rows).toEqual(
      TABLES.map(([table]) => table)
        .toSorted()
        .map((relname) => ({ relname, rls: true, policies: 1 })),
    );
  });
});

describe("the food tables to start with", () => {
  it("are empty: no plan, times or targets until you add them", () => {
    expect(rowsAtStart).toEqual(Object.fromEntries(TABLES.map(([table]) => [table, 0])));
  });
});

describe("what the meal plan and meal times accept", () => {
  it("takes all four meals on a day, in your own words", async () => {
    const sql = planMeal(
      "(2, 'breakfast', 'Idli and sambar'), (2, 'lunch', 'Rajma chawal'), (2, 'snacks', 'Fruit'), (2, 'dinner', 'Roti and sabzi')",
    );
    expect(await refusal(sql)).toBeNull();
  });

  it.each([
    ["a meal that isn't one of the four", planMeal("(2, 'brunch', 'Eggs')"), /fd_plan_meals_meal_check/],
    ["an empty plan", planMeal("(2, 'lunch', '')"), /fd_plan_meals_plan_check/],
    ["a plan over 300 characters", planMeal(`(2, 'lunch', '${"x".repeat(301)}')`), /fd_plan_meals_plan_check/],
    ["a weekday 0", planMeal("(0, 'lunch', 'Dal')"), /fd_plan_meals_weekday_check/],
    ["a weekday 8", planMeal("(8, 'lunch', 'Dal')"), /fd_plan_meals_weekday_check/],
    ["a second plan for one meal of a day", planMeal("(1, 'breakfast', 'Upma')"), /fd_plan_meals_pkey/],
    ["a usual time for a meal that isn't one of the four", "insert into public.fd_meal_times (meal, usual_time) values ('supper', '21:00')", /fd_meal_times_meal_check/],
    ["two usual times for one meal", "insert into public.fd_meal_times (meal, usual_time) values ('breakfast', '09:00')", /fd_meal_times_pkey/],
    ["a usual time row with no time", "insert into public.fd_meal_times (meal, usual_time) values ('lunch', null)", /usual_time/],
  ])("refuses %s", async (_, sql, reason) => {
    expect(await refusal(sql)).toMatch(reason);
  });
});

describe("what targets accept", () => {
  it.each([
    ["a target worded like an active one, in another case", target("('8 GLASSES OF WATER', 3)"), /fd_targets_label_active/],
    ["a target with no words", target("('', 3)"), /fd_targets_label_check/],
    ["a target over 60 characters", target(`('${"x".repeat(61)}', 3)`), /fd_targets_label_check/],
    ["a position of 0", target("('Sleep by 23:00', 0)"), /fd_targets_position_check/],
    ["a position of 51", target("('Sleep by 23:00', 51)"), /fd_targets_position_check/],
  ])("refuses %s", async (_, sql, reason) => {
    expect(await refusal(sql)).toMatch(reason);
  });

  it("lets a new target take the words of an archived one", async () => {
    const sql = `
      update public.fd_targets set archived_at = now() where id = '${WATER}';
      ${target("('8 glasses of water', 3)")};
    `;
    expect(await refusal(sql)).toBeNull();
  });
});

describe("what each day's checks accept", () => {
  it("takes a skipped meal with no plan, and the same meal on the next day", async () => {
    expect(await refusal(mealCheck("('2027-01-04', 'snacks', 'skipped', null), ('2027-01-05', 'breakfast', 'done', 'Poha and chai')"))).toBeNull();
  });

  it.each([
    ["a meal checked twice on one day", mealCheck("('2027-01-04', 'breakfast', 'skipped', null)"), /fd_meal_checks_once/],
    ["a status that isn't done or skipped", mealCheck("('2027-01-04', 'lunch', 'eaten', null)"), /fd_meal_checks_status_check/],
    ["a meal that isn't one of the four", mealCheck("('2027-01-04', 'brunch', 'done', null)"), /fd_meal_checks_meal_check/],
    ["a kept plan over 300 characters", mealCheck(`('2027-01-04', 'lunch', 'done', '${"x".repeat(301)}')`), /fd_meal_checks_plan_check/],
    [
      "a target ticked twice on one day",
      `insert into public.fd_target_checks (day, target_id) values ('2027-01-04', '${WATER}')`,
      /fd_target_checks_once/,
    ],
  ])("refuses %s", async (_, sql, reason) => {
    expect(await refusal(sql)).toMatch(reason);
  });

  it("won't delete a target that's been ticked, and deletes one that never was", async () => {
    expect(await refusal(`delete from public.fd_targets where id = '${WATER}'`)).toMatch(/fd_target_checks_target_id_fkey/);
    expect(await refusal(`delete from public.fd_targets where id = '${PROTEIN}'`)).toBeNull();
  });
});
