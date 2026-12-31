import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asRole, countAs, createTestDatabase } from "./pglite";

const OWNER = "6f1c2a9e-4b7d-4c3e-9a1f-0d2e3c4b5a61";
const STRANGER = "0b9e8d7c-6a5f-4e3d-8c2b-1a0f9e8d7c6b";

const CP_TABLES = [
  "cp_accounts",
  "cp_problems",
  "cp_submissions",
  "cp_contests",
  "cp_rating_changes",
  "cp_sync_state",
  "cp_statements",
  "cp_drafts",
  "cp_templates",
  "cp_solutions",
  "cp_upsolve_dismissals",
  "cp_contest_standings",
  "cp_friend_lists",
  "cp_daily_picks",
] as const;
/** A column each table has, for the UPDATE check: templates belong to no platform. */
const columnOf = (table: (typeof CP_TABLES)[number]) => (table === "cp_templates" ? "language" : "platform");
const CP_VIEWS = [
  "cp_solved_problems",
  "cp_accepted_days",
  "cp_problem_attempts",
  "cp_tag_rating_stats",
  "cp_solved_by_rating",
  "cp_daily_accepted",
  "cp_upsolve_queue",
  "cp_my_contests",
  "cp_problem_tag_counts",
  "cp_tag_practice",
] as const;
const CP_RELATIONS = [...CP_TABLES, ...CP_VIEWS];

// Written as postgres, the table owner, which RLS doesn't apply to.
const SEED = `
  insert into public.app_owner (user_id) values ('${OWNER}');

  insert into public.cp_problems
    (platform, problem_id, contest_id, problem_index, name, rating, tags, solved_count, url)
  values
    ('cf', '4A', '4', 'A', 'Watermelon', 800, '{brute force,math}', 300000,
     'https://codeforces.com/contest/4/problem/A'),
    ('cf', '1985F', '1985', 'F', 'Final Boss', 1500, '{binary search}', 20000,
     'https://codeforces.com/contest/1985/problem/F'),
    ('cf', '2227A', '2227', 'A', 'Lucky Tickets', 1000, '{greedy}', 9000,
     'https://codeforces.com/contest/2227/problem/A'),
    ('cf', '2227B', '2227', 'B', 'Two Piles', 1300, '{math}', 5000,
     'https://codeforces.com/contest/2227/problem/B');

  insert into public.cp_submissions
    (platform, submission_id, problem_id, contest_id, verdict, time_ms, memory_kb, language,
     submitted_at, in_contest, participant_type, passed_test_count)
  values
    -- 15:30 IST on 24 Dec, rejected
    ('cf', 101, '4A', '4', 'WRONG_ANSWER', 30, 100, 'C++20', '2026-12-24T10:00:00Z', false, 'PRACTICE', 3),
    -- 00:30 IST on 25 Dec: the first Accepted on 4A
    ('cf', 102, '4A', '4', 'OK', 31, 100, 'C++20', '2026-12-24T19:00:00Z', false, 'PRACTICE', 20),
    -- 10:30 IST on 25 Dec: 4A again, the same India day
    ('cf', 103, '4A', '4', 'OK', 30, 100, 'C++20', '2026-12-25T05:00:00Z', false, 'PRACTICE', 20),
    -- 17:30 IST on 23 Dec, in a contest
    ('cf', 104, '1985F', '1985', 'OK', 200, 2000, 'C++20', '2026-12-23T12:00:00Z', true, 'CONTESTANT', 40),
    -- Yesterday, rejected: 2227A is in the upsolve queue (its window counts back from now)
    ('cf', 105, '2227A', '2227', 'WRONG_ANSWER', 15, 100, 'C++20', now() - interval '1 day', false, 'PRACTICE', 1);

  insert into public.cp_contests (platform, contest_id, name, phase, start_at, duration_s)
  values ('cf', '1985', 'Codeforces Round 952 (Div. 4)', 'FINISHED', '2024-06-11T14:35:00Z', 8400);

  insert into public.cp_rating_changes
    (platform, contest_id, contest_name, rank, old_rating, new_rating, rated_at)
  values ('cf', '1985', 'Codeforces Round 952 (Div. 4)', 1234, 1394, 1432, '2024-06-11T17:00:00Z');

  insert into public.cp_sync_state (platform, resource, cursor, last_run_at, last_success_at)
  values ('cf', 'submissions', '104', now(), now());

  insert into public.cp_statements
    (platform, problem_id, title, time_limit_ms, memory_limit_mb, sections, samples, source_url)
  values ('cf', '4A', 'Watermelon', 1000, 64, '[{"kind":"legend","html":"<p>Split it.</p>"}]',
          '[{"input":"8\\n","output":"YES\\n"}]', 'https://codeforces.com/problemset/problem/4/A');

  insert into public.cp_drafts (platform, problem_id, language, code)
  values ('cf', '4A', 'cpp', 'int main() {}');

  insert into public.cp_templates (language, code) values ('cpp', '#include <bits/stdc++.h>');

  insert into public.cp_solutions (platform, submission_id, problem_id, language, code)
  values ('cf', 102, '4A', 'cpp', 'int main() {}');

  insert into public.cp_upsolve_dismissals (platform, problem_id) values ('cf', '2227B');

  insert into public.cp_contest_standings (platform, contest_id, phase, fetched_at)
  values ('cf', '1985', 'FINISHED', now());

  insert into public.cp_friend_lists (platform, source, friends)
  values ('cf', 'env', '[{"handle":"tourist","rating":3800}]');

  insert into public.cp_daily_picks (platform, day, slot, problem_id, kind, tag, reason)
  values ('cf', '2026-12-31', 1, '2227A', 'weak', 'greedy', 'greedy at 1000: one of your weakest cells (1 of 3 solved)');
`;

let db: PGlite;

beforeAll(async () => {
  db = await createTestDatabase();
  await db.exec(SEED);
}, 30_000);

describe("Codeforces tables (cp_ migration)", () => {
  it("seeds the Codeforces account for Asish_Uchiha", async () => {
    const { rows } = await db.query<{ handle: string; last_synced_at: Date | null }>(
      "select handle, last_synced_at from public.cp_accounts where platform = 'cf'",
    );
    expect(rows).toEqual([{ handle: "Asish_Uchiha", last_synced_at: null }]);
  });

  it("keeps no previous handles until a rename, and records the 31 Dec rename when the handle is the new one", async () => {
    const before = await db.query<{ previous_handles: string[] }>("select previous_handles from public.cp_accounts where platform = 'cf'");
    expect(before.rows).toEqual([{ previous_handles: [] }]);

    // The migration's own update, run again on an account already renamed by hand: it keeps the old handle once.
    await db.transaction(async (tx) => {
      await tx.exec("update public.cp_accounts set handle = 'MalluAsishReddy' where platform = 'cf'");
      const update = `update public.cp_accounts set previous_handles = array['Asish_Uchiha']
        where platform = 'cf' and handle = 'MalluAsishReddy' and previous_handles = '{}'`;
      await tx.exec(update);
      await tx.exec(update);
      const after = await tx.query<{ handle: string; previous_handles: string[] }>(
        "select handle, previous_handles from public.cp_accounts where platform = 'cf'",
      );
      expect(after.rows).toEqual([{ handle: "MalluAsishReddy", previous_handles: ["Asish_Uchiha"] }]);
      await tx.rollback();
    });
  });

  it("only accepts the platforms in the spec", async () => {
    await expect(
      db.exec(
        "insert into public.cp_contests (platform, contest_id, name, phase, duration_s) values ('xx', '1', 'x', 'BEFORE', 60)",
      ),
    ).rejects.toThrow(/check constraint/);
  });

  it("refuses a submission for a problem it doesn't know", async () => {
    await expect(
      db.exec(`
        insert into public.cp_submissions
          (platform, submission_id, problem_id, verdict, language, submitted_at, in_contest)
        values ('cf', 999, 'missing', 'OK', 'C++20', now(), false)
      `),
    ).rejects.toThrow(/foreign key/);
  });
});

describe("reading as each API role", () => {
  it.each(CP_RELATIONS)("signed out (anon): %s is refused", async (relation) => {
    await expect(countAs(db, "anon", null, relation)).rejects.toThrow(/permission denied/);
  });

  // The views are security_invoker: if they ran with their owner's rights,
  // this user would see the owner's rows through them.
  it.each(CP_RELATIONS)("signed in, not the owner: %s shows no rows", async (relation) => {
    expect(await countAs(db, "authenticated", STRANGER, relation)).toBe(0);
  });

  it.each(CP_RELATIONS)("signed in as the owner: %s shows the rows", async (relation) => {
    expect(await countAs(db, "authenticated", OWNER, relation)).toBeGreaterThan(0);
  });

  it("shows nobody anything while app_owner is empty", async () => {
    const seen = await db.transaction(async (tx) => {
      await tx.exec("delete from public.app_owner");
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: OWNER }),
      ]);
      const { rows } = await tx.query<{ n: number }>(
        "select count(*)::int as n from public.cp_submissions",
      );
      await tx.rollback();
      return rows[0]?.n;
    });
    expect(seen).toBe(0);
    expect(await countAs(db, "authenticated", OWNER, "cp_submissions")).toBe(5);
  });

  it("keeps app_owner away from both API roles", async () => {
    await expect(countAs(db, "anon", null, "app_owner")).rejects.toThrow(/permission denied/);
    await expect(countAs(db, "authenticated", OWNER, "app_owner")).rejects.toThrow(
      /permission denied/,
    );
  });

  it("doesn't let signed-out visitors call private.is_owner()", async () => {
    await expect(
      asRole(db, "anon", null, (tx) => tx.query("select private.is_owner()")),
    ).rejects.toThrow(/permission denied/);
  });

  it("answers private.is_owner() for a signed-in user", async () => {
    const isOwner = (userId: string) =>
      asRole(db, "authenticated", userId, async (tx) => {
        const { rows } = await tx.query<{ owner: boolean }>("select private.is_owner() as owner");
        return rows[0]?.owner;
      });
    expect(await isOwner(OWNER)).toBe(true);
    expect(await isOwner(STRANGER)).toBe(false);
  });
});

describe("writing as each API role", () => {
  it.each(CP_TABLES)("the owner can't insert, update or delete %s", async (table) => {
    for (const statement of [
      `insert into public.${table} default values`,
      `update public.${table} set ${columnOf(table)} = ${columnOf(table)}`,
      `delete from public.${table}`,
    ]) {
      await expect(asRole(db, "authenticated", OWNER, (tx) => tx.exec(statement))).rejects.toThrow(
        /permission denied/,
      );
    }
  });

  it("lets the secret key (service_role) write", async () => {
    const written = await asRole(db, "service_role", null, async (tx) => {
      await tx.exec(`
        insert into public.cp_problems (platform, problem_id, name, url)
        values ('cf', '1A', 'Theatre Square', 'https://codeforces.com/contest/1/problem/A');
        update public.cp_sync_state set last_error = 'test' where resource = 'submissions';
        delete from public.cp_problems where problem_id = '1A';
        insert into public.app_owner (user_id) values ('${OWNER}')
          on conflict (singleton) do update set user_id = excluded.user_id;
      `);
      const { rows } = await tx.query<{ last_error: string }>(
        "select last_error from public.cp_sync_state where resource = 'submissions'",
      );
      await tx.rollback();
      return rows[0]?.last_error;
    });
    expect(written).toBe("test");
  });
});

describe("views", () => {
  it("cp_solved_problems gives the first Accepted of each problem", async () => {
    const { rows } = await db.query<{ problem_id: string; first_solved_at: Date }>(
      "select problem_id, first_solved_at from public.cp_solved_problems order by problem_id",
    );
    expect(rows.map((row) => [row.problem_id, row.first_solved_at.toISOString()])).toEqual([
      ["1985F", "2026-12-23T12:00:00.000Z"],
      ["4A", "2026-12-24T19:00:00.000Z"],
    ]);
  });

  it("cp_accepted_days lists India-time days with an Accepted, once each", async () => {
    const { rows } = await db.query<{ day: string }>(
      "select day::text as day from public.cp_accepted_days order by day",
    );
    expect(rows.map((row) => row.day)).toEqual(["2026-12-23", "2026-12-25"]);
  });
});
