import type { PGlite, Transaction } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asRole, countAs, createTestDatabase } from "./pglite";

/*
 * Money, round 1: categories, expenses (Need, Want or Father), credits and
 * repayments linked to an expense, the allowance, and the family loan.
 * Amounts are integer paise. Access is every module's: signed out nothing,
 * the owner reads, and only the server's secret key (service_role) writes.
 */

const OWNER = "6f1c2a9e-4b7d-4c3e-9a1f-0d2e3c4b5a61";
const STRANGER = "0b9e8d7c-6a5f-4e3d-8c2b-1a0f9e8d7c6b";
const CANTEEN = "11111111-1111-4111-8111-111111111111";
const FOOD = "22222222-2222-4222-8222-222222222222";
const EMPTY = "33333333-3333-4333-8333-333333333333";
const DINNER = "44444444-4444-4444-8444-444444444444";
const SAMOSA = "55555555-5555-4555-8555-555555555555";
const UNUSED = "66666666-6666-4666-8666-666666666666";
const REPAID = "77777777-7777-4777-8777-777777777777";
/** Each table, its rows in the test, and a column to try updating. */
const TABLES = [
  ["mn_categories", 3, "updated_at"],
  ["mn_spends", 2, "updated_at"],
  ["mn_credits", 1, "updated_at"],
  ["mn_allowances", 1, "updated_at"],
  ["mn_family_loan", 2, "updated_at"],
] as const;

let db: PGlite;
/** Each table's rows once the migrations ran, before the test's own rows. */
let rowsAtStart: Record<string, number>;

beforeAll(async () => {
  db = await createTestDatabase();
  rowsAtStart = await countAll();
  await db.exec(`
    insert into public.app_owner (user_id) values ('${OWNER}');
    insert into public.mn_categories (id, name) values ('${CANTEEN}', 'Canteen'), ('${FOOD}', 'Food'), ('${EMPTY}', 'Dinner');
    -- ₹1000 Zing dinner, ₹500 of it repaid by a friend; ₹2 at the canteen.
    insert into public.mn_spends (id, day, amount_paise, remarks, kind, category_id, category_by) values
      ('${DINNER}', '2027-01-05', 100000, 'zing dinner', 'want', '${FOOD}', 'you'),
      ('${SAMOSA}', '2027-01-05', 200, 'canteen', 'need', '${CANTEEN}', 'guess');
    insert into public.mn_credits (id, day, amount_paise, reason, repays_id) values
      ('${REPAID}', '2027-01-06', 50000, 'Rahul for zing', '${DINNER}');
    insert into public.mn_allowances (id, day, amount_paise) values (gen_random_uuid(), '2027-01-01', 800000);
    insert into public.mn_family_loan (id, day, kind, amount_paise, purpose, note) values
      (gen_random_uuid(), '2027-01-02', 'borrowed', 2000000, 'investing', 'index fund'),
      (gen_random_uuid(), '2027-01-20', 'repaid', 500000, null, null);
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

const spend = (values: string) =>
  `insert into public.mn_spends (id, day, amount_paise, remarks, kind, category_id, category_by) values ${values}`;
const credit = (values: string) => `insert into public.mn_credits (id, day, amount_paise, reason, repays_id) values ${values}`;
const loan = (values: string) => `insert into public.mn_family_loan (id, day, kind, amount_paise, purpose, note) values ${values}`;
const allowance = (values: string) => `insert into public.mn_allowances (id, day, amount_paise, note) values ${values}`;

describe("who reads and writes the money tables", () => {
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
        insert into public.mn_categories (name) values ('Cab');
        ${spend(`(gen_random_uuid(), '2027-01-07', 3500000, 'mess bill', 'father', null, null)`)};
        ${credit("(gen_random_uuid(), '2027-01-07', 50000, 'movie ticket', null)")};
        ${allowance("(gen_random_uuid(), '2027-02-01', 800000, 'February')")};
        ${loan("(gen_random_uuid(), '2027-01-08', 'borrowed', 100000, 'other', null)")};
      `);
      const { rows } = await tx.query<Record<string, number>>(`
        select ${TABLES.map(([table]) => `(select count(*)::int from public.${table}) as ${table}`).join(", ")}
      `);
      return rows[0];
    });
    expect(counts).toEqual({ mn_categories: 4, mn_spends: 3, mn_credits: 2, mn_allowances: 2, mn_family_loan: 3 });
  });

  it("has row-level security on the five tables, each with the owner's read policy", async () => {
    const { rows } = await db.query<{ relname: string; rls: boolean; policies: number }>(
      `
      select c.relname, c.relrowsecurity as rls,
             (select count(*)::int from pg_policies p where p.tablename = c.relname) as policies
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and c.relname = any($1)
      order by c.relname
    `,
      [TABLES.map(([table]) => table)],
    );
    expect(rows).toEqual(
      TABLES.map(([table]) => table)
        .toSorted()
        .map((relname) => ({ relname, rls: true, policies: 1 })),
    );
  });
});

describe("the money tables to start with", () => {
  it("are empty: nothing is logged until you log it", () => {
    expect(rowsAtStart).toEqual(Object.fromEntries(TABLES.map(([table]) => [table, 0])));
  });
});

describe("what categories accept", () => {
  it("keeps similar names apart: Food, Dinner and Drink are three categories", async () => {
    expect(await refusal("insert into public.mn_categories (name) values ('Drink'), ('Breakfast'), ('Bill'), ('Mess bill')")).toBeNull();
  });

  it.each([
    ["a name that's another's in another case", "insert into public.mn_categories (name) values ('CANTEEN')", /mn_categories_name/],
    ["an empty name", "insert into public.mn_categories (name) values ('')", /mn_categories_name_check/],
    ["a name over 40 characters", `insert into public.mn_categories (name) values ('${"x".repeat(41)}')`, /mn_categories_name_check/],
  ])("refuses %s", async (_, sql, reason) => {
    expect(await refusal(sql)).toMatch(reason);
  });

  it("won't delete a category with expenses, and deletes one without", async () => {
    expect(await refusal(`delete from public.mn_categories where id = '${FOOD}'`)).toMatch(/mn_spends_category_id_fkey/);
    expect(await refusal(`delete from public.mn_categories where id = '${EMPTY}'`)).toBeNull();
  });
});

describe("what expenses accept", () => {
  it("takes one paise, ₹10 lakh, and an expense with no category", async () => {
    const sql = spend(`
      (gen_random_uuid(), '2027-01-05', 1, 'toffee', 'want', null, null),
      (gen_random_uuid(), '2027-01-05', 100000000, 'laptop', 'need', null, null)
    `);
    expect(await refusal(sql)).toBeNull();
  });

  it.each([
    ["the same id twice (a retried Log)", spend(`('${SAMOSA}', '2027-01-05', 200, 'canteen', 'need', null, null)`), /mn_spends_pkey/],
    ["no id", spend("(null, '2027-01-05', 200, 'canteen', 'need', null, null)"), /id/],
    ["₹0", spend("(gen_random_uuid(), '2027-01-05', 0, 'canteen', 'need', null, null)"), /mn_spends_amount_paise_check/],
    ["a negative amount", spend("(gen_random_uuid(), '2027-01-05', -200, 'canteen', 'need', null, null)"), /mn_spends_amount_paise_check/],
    ["over ₹10 lakh", spend("(gen_random_uuid(), '2027-01-05', 100000001, 'car', 'want', null, null)"), /mn_spends_amount_paise_check/],
    ["no remarks", spend("(gen_random_uuid(), '2027-01-05', 200, '', 'need', null, null)"), /mn_spends_remarks_check/],
    ["remarks over 120 characters", spend(`(gen_random_uuid(), '2027-01-05', 200, '${"x".repeat(121)}', 'need', null, null)`), /mn_spends_remarks_check/],
    ["a kind that isn't Need, Want or Father", spend("(gen_random_uuid(), '2027-01-05', 200, 'canteen', 'mother', null, null)"), /mn_spends_kind_check/],
    ["a category with no one who chose it", spend(`(gen_random_uuid(), '2027-01-05', 200, 'canteen', 'need', '${CANTEEN}', null)`), /mn_spends_category_by/],
    ["a chooser with no category", spend("(gen_random_uuid(), '2027-01-05', 200, 'canteen', 'need', null, 'you')"), /mn_spends_category_by/],
    ["a chooser that isn't you or a guess", spend(`(gen_random_uuid(), '2027-01-05', 200, 'canteen', 'need', '${CANTEEN}', 'friend')`), /mn_spends_category_by_check/],
    ["a category that isn't there", spend(`(gen_random_uuid(), '2027-01-05', 200, 'canteen', 'need', '${UNUSED}', 'you')`), /mn_spends_category_id_fkey/],
  ])("refuses %s", async (_, sql, reason) => {
    expect(await refusal(sql)).toMatch(reason);
  });

  it("won't delete an expense with a repayment, and deletes one without", async () => {
    expect(await refusal(`delete from public.mn_spends where id = '${DINNER}'`)).toMatch(/mn_credits_repays_id_fkey/);
    expect(await refusal(`delete from public.mn_spends where id = '${SAMOSA}'`)).toBeNull();
  });
});

describe("what credits, the allowance and the family loan accept", () => {
  it("takes a second repayment on an expense, and a credit with no expense", async () => {
    const sql = credit(`(gen_random_uuid(), '2027-01-07', 20000, 'Priya for zing', '${DINNER}'), (gen_random_uuid(), '2027-01-07', 50000, 'movie ticket', null)`);
    expect(await refusal(sql)).toBeNull();
  });

  it.each([
    ["a credit of ₹0", credit("(gen_random_uuid(), '2027-01-07', 0, 'movie ticket', null)"), /mn_credits_amount_paise_check/],
    ["a credit with no reason", credit("(gen_random_uuid(), '2027-01-07', 500, '', null)"), /mn_credits_reason_check/],
    ["a repayment of an expense that isn't there", credit(`(gen_random_uuid(), '2027-01-07', 500, 'Rahul', '${UNUSED}')`), /mn_credits_repays_id_fkey/],
    ["an allowance of ₹0", allowance("(gen_random_uuid(), '2027-02-01', 0, null)"), /mn_allowances_amount_paise_check/],
    ["an allowance with an empty note", allowance("(gen_random_uuid(), '2027-02-01', 800000, '')"), /mn_allowances_note_check/],
    ["a borrowing with no purpose", loan("(gen_random_uuid(), '2027-01-08', 'borrowed', 100000, null, null)"), /mn_family_loan_purpose/],
    ["a repayment with a purpose", loan("(gen_random_uuid(), '2027-01-08', 'repaid', 100000, 'other', null)"), /mn_family_loan_purpose/],
    ["a purpose that isn't investing or other", loan("(gen_random_uuid(), '2027-01-08', 'borrowed', 100000, 'phone', null)"), /mn_family_loan_purpose_check/],
    ["a movement that isn't borrowed or repaid", loan("(gen_random_uuid(), '2027-01-08', 'gift', 100000, null, null)"), /mn_family_loan_kind_check/],
    ["a loan movement of ₹0", loan("(gen_random_uuid(), '2027-01-08', 'repaid', 0, null, null)"), /mn_family_loan_amount_paise_check/],
  ])("refuses %s", async (_, sql, reason) => {
    expect(await refusal(sql)).toMatch(reason);
  });
});

describe("merging categories", () => {
  it("moves the expenses to the other category and deletes the duplicate, answering how many moved", async () => {
    const after = await asServer(async (tx) => {
      const { rows } = await tx.query<{ moved: number }>(`select public.mn_merge_categories('${CANTEEN}', '${FOOD}') as moved`);
      const spends = await tx.query<{ n: number }>(`select count(*)::int as n from public.mn_spends where category_id = '${FOOD}'`);
      const gone = await tx.query<{ n: number }>(`select count(*)::int as n from public.mn_categories where id = '${CANTEEN}'`);
      return { moved: rows[0]?.moved, inFood: spends.rows[0]?.n, canteenLeft: gone.rows[0]?.n };
    });
    expect(after).toEqual({ moved: 1, inFood: 2, canteenLeft: 0 });
  });

  it.each([
    ["into itself", `select public.mn_merge_categories('${FOOD}', '${FOOD}')`, /can't be merged into itself/],
    ["into a category that isn't there", `select public.mn_merge_categories('${FOOD}', '${UNUSED}')`, /no category to merge into/],
    ["a category that isn't there", `select public.mn_merge_categories('${UNUSED}', '${FOOD}')`, /no category to merge\./],
  ])("refuses a merge %s, changing nothing", async (_, sql, reason) => {
    expect(await refusal(sql)).toMatch(reason);
  });

  it("can't be run by the owner or anyone signed out: only the server merges", async () => {
    const sql = `select public.mn_merge_categories('${CANTEEN}', '${FOOD}')`;
    await expect(asRole(db, "authenticated", OWNER, (tx) => tx.exec(sql))).rejects.toThrow(/permission denied/);
    await expect(asRole(db, "anon", null, (tx) => tx.exec(sql))).rejects.toThrow(/permission denied/);
  });
});
