import type { PGlite, Transaction } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { roundTypeOf } from "@/lib/contests/round-type";
import { asRole, countAs, createTestDatabase } from "./pglite";

/*
 * Codeforces rounds in the Planner: which types are in by default, your word
 * on a round, and each round's Kernel calendar event. The owner reads the
 * first two; the events are the server's only, as pl_calendar_events are.
 */

const OWNER = "6f1c2a9e-4b7d-4c3e-9a1f-0d2e3c4b5a61";
const STRANGER = "0b9e8d7c-6a5f-4e3d-8c2b-1a0f9e8d7c6b";
const READ_TABLES = [
  ["pl_contest_types", 8],
  ["pl_contest_plans", 1],
] as const;

let db: PGlite;

beforeAll(async () => {
  db = await createTestDatabase();
  await db.exec(`
    insert into public.app_owner (user_id) values ('${OWNER}');
    insert into public.pl_contest_plans (contest_id, decision) values ('2090', 'skip');
    insert into public.pl_contest_events (contest_id, event_id, start_at, end_at, fingerprint, event_updated_at)
    values ('2091', 'evt1', '2027-01-09T14:35:00Z', '2027-01-09T16:35:00Z', 'Codeforces Round 1001 (Div. 2)|…', now());
  `);
}, 30_000);

/** Runs `work` as the server's secret key, then undoes it. */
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

describe("who reads and writes the round types and your word on rounds", () => {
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
      `update public.${table} set ${table === "pl_contest_types" ? "included = true" : "decided_at = now()"}`,
      `delete from public.${table}`,
    ]) {
      await expect(asRole(db, "authenticated", OWNER, (tx) => tx.exec(statement))).rejects.toThrow(/permission denied/);
    }
  });

  it("lets the secret key (service_role) write both", async () => {
    const written = await asServer(async (tx) => {
      await tx.exec(`
        update public.pl_contest_types set included = true where round_type = 'div1';
        insert into public.pl_contest_plans (contest_id, decision) values ('2092', 'include');
        update public.pl_contest_plans set decision = 'include' where contest_id = '2090';
      `);
      const { rows } = await tx.query<{ included: number; plans: number }>(`
        select (select count(*)::int from public.pl_contest_types where included) as included,
               (select count(*)::int from public.pl_contest_plans where decision = 'include') as plans
      `);
      return rows[0];
    });
    expect(written).toEqual({ included: 8, plans: 2 });
  });
});

describe("who reads the rounds' calendar events", () => {
  it("signed out (anon) is refused", async () => {
    await expect(countAs(db, "anon", null, "pl_contest_events")).rejects.toThrow(/permission denied/);
  });

  it.each([
    ["not the owner", STRANGER],
    ["the owner", OWNER],
  ])("signed in as %s is refused too", async (_, user) => {
    await expect(countAs(db, "authenticated", user, "pl_contest_events")).rejects.toThrow(/permission denied/);
  });

  it("the secret key (service_role) reads them", async () => {
    const count = await asServer(async (tx) => (await tx.query<{ n: number }>("select count(*)::int as n from public.pl_contest_events")).rows[0]?.n);
    expect(count).toBe(1);
  });
});

describe("row-level security", () => {
  it("is on for all three tables, with the owner's read policy on the two the owner reads", async () => {
    const { rows } = await db.query<{ relname: string; rls: boolean; policies: number }>(`
      select c.relname, c.relrowsecurity as rls,
             (select count(*)::int from pg_policies p where p.tablename = c.relname) as policies
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname in ('pl_contest_types', 'pl_contest_plans', 'pl_contest_events')
      order by c.relname
    `);
    expect(rows).toEqual([
      { relname: "pl_contest_events", rls: true, policies: 0 },
      { relname: "pl_contest_plans", rls: true, policies: 1 },
      { relname: "pl_contest_types", rls: true, policies: 1 },
    ]);
  });
});

describe("the round types in the Planner to start with", () => {
  it("are every type but pure Div. 1", async () => {
    const { rows } = await db.query<{ round_type: string; included: boolean }>(
      "select round_type, included from public.pl_contest_types order by round_type",
    );
    expect(rows).toEqual([
      { round_type: "div1", included: false },
      { round_type: "div12", included: true },
      { round_type: "div2", included: true },
      { round_type: "div3", included: true },
      { round_type: "div4", included: true },
      { round_type: "edu", included: true },
      { round_type: "global", included: true },
      { round_type: "other", included: true },
    ]);
  });

  it("are read the same by cp_round_type() and roundTypeOf()", async () => {
    const names = [
      "Codeforces Round 1001 (Div. 1)",
      "Codeforces Round 1001 (Div. 2)",
      "Codeforces Round 1002 (Div. 3)",
      "Codeforces Round 1003 (Div. 4)",
      "Codeforces Round 1004 (Div. 1 + Div. 2)",
      "CodeTON Round 10 (Div. 1 + Div. 2, Rated, Prizes!)",
      "Codeforces Round 1005 (Div.1+Div.2)",
      "Educational Codeforces Round 180 (Rated for Div. 2)",
      "Codeforces Global Round 30",
      "Good Bye 2026",
      "Kotlin Heroes: Episode 12",
    ];
    const { rows } = await db.query<{ name: string; round_type: string }>(
      "select name, public.cp_round_type(name) as round_type from unnest($1::text[]) as name",
      [names],
    );
    expect(rows.map((row) => row.round_type)).toEqual(names.map(roundTypeOf));
  });

  it("are cp_round_type()'s values and no others", async () => {
    const { rows } = await db.query<{ round_type: string }>(`
      select public.cp_round_type(name) as round_type from (values
        ('Codeforces Round 1001 (Div. 1)'), ('Codeforces Round 1001 (Div. 2)'), ('Codeforces Round 1002 (Div. 3)'),
        ('Codeforces Round 1003 (Div. 4)'), ('Educational Codeforces Round 180 (Rated for Div. 2)'),
        ('Codeforces Global Round 30'), ('Codeforces Round 1004 (Div. 1 + Div. 2)'), ('Good Bye 2026')
      ) as rounds (name)
      except select round_type from public.pl_contest_types
    `);
    expect(rows).toEqual([]);
    expect(await refusal("insert into public.pl_contest_types (round_type, included) values ('div5', true)")).toMatch(
      /pl_contest_types_round_type_check/,
    );
  });
});

describe("what the plans and events accept", () => {
  it.each([
    ["a contest id that isn't a number", "insert into public.pl_contest_plans (contest_id, decision) values ('gym1', 'skip')", /pl_contest_plans_contest_id_check/],
    ["a word other than include or skip", "insert into public.pl_contest_plans (contest_id, decision) values ('2093', 'maybe')", /pl_contest_plans_decision_check/],
    ["a round twice", "insert into public.pl_contest_plans (contest_id, decision) values ('2090', 'include')", /pl_contest_plans_pkey/],
    [
      "an event that ends before it starts",
      "insert into public.pl_contest_events (contest_id, event_id, start_at, end_at, fingerprint, event_updated_at) values ('2093', 'evt2', '2027-01-09T16:35:00Z', '2027-01-09T14:35:00Z', 'x', now())",
      /pl_contest_events_time_check/,
    ],
    [
      "one event for two rounds",
      "insert into public.pl_contest_events (contest_id, event_id, start_at, end_at, fingerprint, event_updated_at) values ('2093', 'evt1', '2027-01-09T14:35:00Z', '2027-01-09T16:35:00Z', 'x', now())",
      /pl_contest_events_event_id_key/,
    ],
  ])("refuses %s", async (_, sql, reason) => {
    expect(await refusal(sql)).toMatch(reason);
  });
});
