import type { PGlite, Transaction } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asRole, createTestDatabase } from "./pglite";

/*
 * The milestone 7 migration: the contest's scoring kind, first-seen times,
 * your results, the rounds you take part in, and the upsolve queue's held
 * contest attempts and opened problems. Written as the server writes them
 * (service_role); rls.test.ts checks who may read them.
 */

let db: PGlite;

beforeAll(async () => {
  db = await createTestDatabase();
  await db.exec(`
    insert into public.cp_problems (platform, problem_id, contest_id, problem_index, name, rating, tags, url)
    values
      ('cf', '2301A', '2301', 'A', 'First', 800, '{}', 'https://codeforces.com/contest/2301/problem/A'),
      ('cf', '2301B', '2301', 'B', 'Second', 1200, '{}', 'https://codeforces.com/contest/2301/problem/B'),
      ('cf', '2301C', '2301', 'C', 'Third', 1600, '{}', 'https://codeforces.com/contest/2301/problem/C'),
      ('cf', '2301D', '2301', 'D', 'Fourth', 2000, '{}', 'https://codeforces.com/contest/2301/problem/D'),
      ('cf', '1A', '1', 'A', 'Practice', 1000, '{}', 'https://codeforces.com/contest/1/problem/A');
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

/** Round 2301: started `startedDaysAgo` days ago, two hours long, in `phase`. */
function round(tx: Transaction, phase: string, startedDaysAgo = 2, registered: boolean | null = null) {
  return tx.query(
    `insert into public.cp_contests (platform, contest_id, name, phase, start_at, duration_s, registered, kind)
     values ('cf', '2301', 'Good Bye 2026', $1, now() - make_interval(days => $2), 7200, $3, 'CF')`,
    [phase, startedDaysAgo, registered],
  );
}

/** A submission `hoursAfterStart` hours after round 2301's start (2 days ago), in the round or not. */
function submit(tx: Transaction, id: number, problemId: string, verdict: string, inContest: boolean, hoursAfterStart = 1) {
  const contestId = problemId.startsWith("2301") ? "2301" : "1";
  return tx.query(
    `insert into public.cp_submissions
       (platform, submission_id, problem_id, contest_id, verdict, language, submitted_at, in_contest, participant_type)
     values ('cf', $1, $2, $3, $4, 'C++20 (GCC 13-64)', now() - interval '2 days' + make_interval(secs => $5::float8 * 3600), $6, $7)`,
    [id, problemId, contestId, verdict, hoursAfterStart, inContest, inContest ? "CONTESTANT" : "PRACTICE"],
  );
}

/** Captures problem `problemId`'s statement `hoursAfterStart` hours after the round's start. */
function capture(tx: Transaction, problemId: string, hoursAfterStart: number) {
  return tx.query(
    `insert into public.cp_statements (platform, problem_id, title, sections, samples, source_url, first_captured_at)
     values ('cf', $1, 'X', '[]', '[]', 'https://codeforces.com/', now() - interval '2 days' + make_interval(secs => $2::float8 * 3600))`,
    [problemId, hoursAfterStart],
  );
}

interface QueueRow {
  problem_id: string;
  wrong_attempts: number;
  last_verdict: string | null;
  source: string;
  contest_name: string | null;
}

async function queue(tx: Transaction): Promise<QueueRow[]> {
  const { rows } = await tx.query<QueueRow>(
    `select problem_id, wrong_attempts, last_verdict, source, contest_name
     from public.cp_upsolve_queue order by problem_id`,
  );
  return rows;
}

describe("new columns", () => {
  it("takes a contest's scoring kind, and nothing else", async () => {
    await expect(
      asServer((tx) =>
        tx.exec(
          `insert into public.cp_contests (platform, contest_id, name, phase, duration_s, kind)
           values ('cf', '9', 'x', 'BEFORE', 60, 'POINTS')`,
        ),
      ),
    ).rejects.toThrow(/check constraint/);
  });

  it("keeps a statement's first capture and a draft's first save when they're saved again", async () => {
    const [statement, draft] = await asServer(async (tx) => {
      await capture(tx, "2301A", 1);
      await tx.exec(`
        insert into public.cp_statements (platform, problem_id, title, sections, samples, source_url)
        values ('cf', '2301A', 'Again', '[]', '[]', 'https://codeforces.com/')
        on conflict (platform, problem_id) do update set title = excluded.title, captured_at = now();
        insert into public.cp_drafts (platform, problem_id, language, code) values ('cf', '2301A', 'cpp', 'a');
      `);
      await tx.exec(`update public.cp_drafts set created_at = now() - interval '3 days'`);
      await tx.exec(`
        insert into public.cp_drafts (platform, problem_id, language, code) values ('cf', '2301A', 'cpp', 'b')
        on conflict (platform, problem_id, language) do update set code = excluded.code, updated_at = now();
      `);
      const statements = await tx.query<{ earlier: boolean }>(
        "select first_captured_at < captured_at as earlier from public.cp_statements",
      );
      const drafts = await tx.query<{ earlier: boolean }>("select created_at < updated_at as earlier from public.cp_drafts");
      return [statements.rows[0]?.earlier, drafts.rows[0]?.earlier];
    });
    expect([statement, draft]).toEqual([true, true]);
  });
});

describe("cp_my_contests", () => {
  it("lists a round you registered for, with its end", async () => {
    const rows = await asServer(async (tx) => {
      await round(tx, "BEFORE", -1, true);
      const { rows } = await tx.query<{ contest_id: string; submitted: boolean; hours: number }>(
        `select contest_id, submitted, extract(epoch from end_at - start_at)::int / 3600 as hours from public.cp_my_contests`,
      );
      return rows;
    });
    expect(rows).toEqual([{ contest_id: "2301", submitted: false, hours: 2 }]);
  });

  it("lists a round you submitted to as a contestant, registered or not", async () => {
    const rows = await asServer(async (tx) => {
      await round(tx, "FINISHED");
      await submit(tx, 1, "2301A", "OK", true);
      const { rows } = await tx.query<{ submitted: boolean }>("select submitted from public.cp_my_contests");
      return rows;
    });
    expect(rows).toEqual([{ submitted: true }]);
  });

  it("lists a round whose contest view you opened while it ran, though you neither registered nor submitted", async () => {
    const rows = await asServer(async (tx) => {
      await round(tx, "CODING", 0, false);
      await tx.exec(`update public.cp_contests set followed_at = now() where contest_id = '2301'`);
      const { rows } = await tx.query<{ contest_id: string; submitted: boolean }>(
        "select contest_id, submitted from public.cp_my_contests",
      );
      return rows;
    });
    expect(rows).toEqual([{ contest_id: "2301", submitted: false }]);
  });

  it("leaves out a round you only practised afterwards, or weren't registered for", async () => {
    const count = await asServer(async (tx) => {
      await round(tx, "FINISHED", 2, false);
      await submit(tx, 1, "2301A", "WRONG_ANSWER", false, 30);
      const { rows } = await tx.query<{ n: number }>("select count(*)::int as n from public.cp_my_contests");
      return rows[0]?.n;
    });
    expect(count).toBe(0);
  });
});

describe("cp_upsolve_queue and rounds", () => {
  it("holds a round's attempts until it's over", async () => {
    const [during, after] = await asServer(async (tx) => {
      await round(tx, "PENDING_SYSTEM_TEST");
      await submit(tx, 1, "2301B", "WRONG_ANSWER", true);
      const during = await queue(tx);
      await tx.exec(`update public.cp_contests set phase = 'FINISHED'`);
      return [during, await queue(tx)];
    });
    expect(during).toEqual([]);
    expect(after).toEqual([
      { problem_id: "2301B", wrong_attempts: 1, last_verdict: "WRONG_ANSWER", source: "contest", contest_name: "Good Bye 2026" },
    ]);
  });

  it("counts practice attempts at once, as before", async () => {
    const rows = await asServer(async (tx) => {
      await round(tx, "CODING");
      await submit(tx, 1, "1A", "WRONG_ANSWER", false);
      return queue(tx);
    });
    expect(rows).toEqual([
      { problem_id: "1A", wrong_attempts: 1, last_verdict: "WRONG_ANSWER", source: "practice", contest_name: null },
    ]);
  });

  it("adds problems you opened during a round you took part in and never submitted", async () => {
    const rows = await asServer(async (tx) => {
      await round(tx, "FINISHED");
      await submit(tx, 1, "2301A", "OK", true);
      await capture(tx, "2301A", 0.2);
      await capture(tx, "2301C", 1.5);
      // Opened after the round: not part of it.
      await capture(tx, "2301D", 5);
      // A draft started during the round counts as opened too.
      await tx.exec(
        `insert into public.cp_drafts (platform, problem_id, language, code, created_at)
         values ('cf', '2301B', 'cpp', 'x', now() - interval '2 days' + interval '30 minutes')`,
      );
      return queue(tx);
    });
    expect(rows).toEqual([
      { problem_id: "2301B", wrong_attempts: 0, last_verdict: null, source: "contest", contest_name: "Good Bye 2026" },
      { problem_id: "2301C", wrong_attempts: 0, last_verdict: null, source: "contest", contest_name: "Good Bye 2026" },
    ]);
  });

  it("holds opened problems until the round is over, and skips rounds you weren't in", async () => {
    const [running, notIn] = await asServer(async (tx) => {
      await round(tx, "SYSTEM_TEST", 2, true);
      await capture(tx, "2301C", 1);
      const running = await queue(tx);
      await tx.exec(`update public.cp_contests set phase = 'FINISHED', registered = null`);
      return [running, await queue(tx)];
    });
    expect(running).toEqual([]);
    expect(notIn).toEqual([]);
  });

  it("lists an opened problem you tried as tried, once", async () => {
    const rows = await asServer(async (tx) => {
      await round(tx, "FINISHED", 2, true);
      await capture(tx, "2301C", 1);
      await submit(tx, 1, "2301C", "TIME_LIMIT_EXCEEDED", true);
      return queue(tx);
    });
    expect(rows).toEqual([
      { problem_id: "2301C", wrong_attempts: 1, last_verdict: "TIME_LIMIT_EXCEEDED", source: "contest", contest_name: "Good Bye 2026" },
    ]);
  });

  it("lets go of a round's problems 60 days after it ended", async () => {
    const rows = await asServer(async (tx) => {
      await round(tx, "FINISHED", 61, true);
      await tx.query(
        `insert into public.cp_statements (platform, problem_id, title, sections, samples, source_url, first_captured_at)
         values ('cf', '2301C', 'X', '[]', '[]', 'https://codeforces.com/', now() - interval '61 days' + interval '1 hour')`,
      );
      return queue(tx);
    });
    expect(rows).toEqual([]);
  });
});

describe("cp_contest_standings", () => {
  it("lets one request at a time fetch a round's standings", async () => {
    const claims = await asServer(async (tx) => {
      await tx.exec(`insert into public.cp_contest_standings (platform, contest_id) values ('cf', '2301')`);
      // The claim the store makes: no fetch under way, or its lease is over.
      const claim = async () => {
        const { rows } = await tx.query(
          `update public.cp_contest_standings set fetching_until = now() + interval '1 minute'
           where contest_id = '2301' and (fetching_until is null or fetching_until < now())
           returning contest_id`,
        );
        return rows.length;
      };
      return [await claim(), await claim()];
    });
    expect(claims).toEqual([1, 0]);
  });

  it("keeps the problems and lines as lists", async () => {
    await expect(
      asServer((tx) =>
        tx.exec(`insert into public.cp_contest_standings (platform, contest_id, rows) values ('cf', '2301', '{}')`),
      ),
    ).rejects.toThrow(/check constraint/);
  });
});

describe("cp_friend_lists", () => {
  it("keeps one list per platform, from the API or the env var", async () => {
    await expect(
      asServer((tx) =>
        tx.exec(`insert into public.cp_friend_lists (platform, source) values ('cf', 'scraped')`),
      ),
    ).rejects.toThrow(/check constraint/);
    const rows = await asServer(async (tx) => {
      await tx.exec(`
        insert into public.cp_friend_lists (platform, source, friends) values ('cf', 'env', '[]');
        insert into public.cp_friend_lists (platform, source, friends)
        values ('cf', 'api', '[{"handle":"tourist","rating":3800}]')
        on conflict (platform) do update set source = excluded.source, friends = excluded.friends;
      `);
      const { rows } = await tx.query<{ source: string; friends: unknown }>("select source, friends from public.cp_friend_lists");
      return rows;
    });
    expect(rows).toEqual([{ source: "api", friends: [{ handle: "tourist", rating: 3800 }] }]);
  });
});

describe("cp_take_api_slot", () => {
  it("gives each caller its own moment, 2 s after the last", async () => {
    const gaps = await asServer(async (tx) => {
      const slots: number[] = [];
      for (let call = 0; call < 3; call += 1) {
        const { rows } = await tx.query<{ slot: Date }>("select public.cp_take_api_slot('cf', 2000) as slot");
        slots.push(rows[0]?.slot.getTime() ?? 0);
      }
      return [slots[1]! - slots[0]!, slots[2]! - slots[1]!];
    });
    expect(gaps.every((gap) => gap >= 2000 && gap < 2100)).toBe(true);
  });

  it("is the server's alone", async () => {
    for (const role of ["anon", "authenticated"] as const) {
      await expect(
        asRole(db, role, null, (tx) => tx.query("select public.cp_take_api_slot('cf', 2000)")),
      ).rejects.toThrow(/permission denied/);
    }
  });
});
