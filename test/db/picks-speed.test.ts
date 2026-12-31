import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asRole, createTestDatabase, type ApiRole } from "./pglite";

/*
 * cp_pick_candidates at production's size (about 11,700 problems, 2,200
 * rounds, 1,200 submissions), read as the signed-in owner. Row-level security
 * made Postgres guess one row per table, and it worked the upsolve queue's view
 * out once per candidate problem: seconds a call, past Supabase's 8 s
 * statement timeout on production's data. As the owner it should cost about
 * what it costs the server, which RLS doesn't apply to.
 */

const OWNER = "6f1c2a9e-4b7d-4c3e-9a1f-0d2e3c4b5a61";
let db: PGlite;

beforeAll(async () => {
  db = await createTestDatabase();
  await db.exec(`
    insert into public.app_owner (singleton, user_id) values (true, '${OWNER}');
    insert into public.cp_contests (platform, contest_id, name, phase, start_at, duration_s, kind)
      select 'cf', g::text, 'Codeforces Round ' || g || ' (Div. 2)', 'FINISHED', now() - make_interval(days => 2300 - g), 7200, 'CF'
      from generate_series(1, 2186) g;
    insert into public.cp_problems (platform, problem_id, contest_id, problem_index, name, rating, tags, solved_count, url)
      select 'cf', c || chr(65 + i), c::text, chr(65 + i), 'P' || c || i, 800 + ((c * 7 + i * 13) % 28) * 100,
             array[(array['dp','greedy','math','graphs','trees','strings','dsu','brute force'])[1 + (c + i) % 8]],
             (c * 37 + i * 101) % 40000, 'https://codeforces.com/contest/' || c || '/problem/' || chr(65 + i)
      from generate_series(1, 2186) c, generate_series(0, 4) i;
    insert into public.cp_submissions (platform, submission_id, problem_id, contest_id, verdict, language, submitted_at, in_contest, participant_type, passed_test_count)
      select 'cf', g, (1 + (g * 13) % 2186) || chr(65 + g % 5), (1 + (g * 13) % 2186)::text,
             case when g % 3 = 0 then 'WRONG_ANSWER' else 'OK' end, 'C++20', now() - make_interval(days => g % 900),
             g % 4 = 0, case when g % 4 = 0 then 'CONTESTANT' else 'PRACTICE' end, 5
      from generate_series(1, 1184) g;
    analyze;
  `);
}, 120_000);

/** The candidates for a 1470-rated account, and how long reading them took, as `role`. */
async function candidatesAs(role: ApiRole, userId: string | null) {
  return asRole(db, role, userId, async (tx) => {
    const started = performance.now();
    const { rows } = await tx.query<{ problem_id: string }>("select problem_id from public.cp_pick_candidates(1400, 1800, 1000, 30)");
    return { ids: rows.map((row) => row.problem_id), ms: performance.now() - started };
  });
}

describe("cp_pick_candidates at production's size", () => {
  it("costs the owner about what it costs the server, with the same rows", async () => {
    // Once each first, so neither run pays for warming up.
    await candidatesAs("service_role", null);
    await candidatesAs("authenticated", OWNER);

    const server = await candidatesAs("service_role", null);
    const owner = await candidatesAs("authenticated", OWNER);

    expect(owner.ids).toEqual(server.ids);
    expect(owner.ids.length).toBeGreaterThan(1000);
    // Was over 100 times slower; a generous bound, so a busy machine doesn't fail it.
    expect(owner.ms).toBeLessThan(server.ms * 10 + 300);
  }, 60_000);
});
