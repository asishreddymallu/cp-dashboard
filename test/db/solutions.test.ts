import type { PGlite, Transaction } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asRole, createTestDatabase } from "./pglite";

/*
 * The milestone 6b tables and view: the solutions saved to GitHub, the
 * dismissals, and the upsolve queue built from them and the submissions.
 * Written here as the server writes them, with the secret key (service_role);
 * rls.test.ts checks who may read and write them.
 */

const SHA = "0123456789abcdef0123456789abcdef01234567";

let db: PGlite;

beforeAll(async () => {
  db = await createTestDatabase();
  await db.exec(`
    insert into public.cp_problems (platform, problem_id, contest_id, problem_index, name, rating, tags, url)
    values
      ('cf', '2227A', '2227', 'A', 'Lucky Tickets', 1000, '{greedy}', 'https://codeforces.com/contest/2227/problem/A'),
      ('cf', '2227B', '2227', 'B', 'Two Piles', 1300, '{math}', 'https://codeforces.com/contest/2227/problem/B'),
      ('cf', '2227C', '2227', 'C', 'Paths', null, '{graphs}', 'https://codeforces.com/contest/2227/problem/C'),
      ('cf', '2227D', '2227', 'D', 'Trees', 1900, '{trees}', 'https://codeforces.com/contest/2227/problem/D');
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

/** A submission `daysAgo` days back from now (the queue's window counts from now). */
function submit(tx: Transaction, id: number, problemId: string, verdict: string, daysAgo: number) {
  return tx.query(
    `insert into public.cp_submissions
       (platform, submission_id, problem_id, contest_id, verdict, language, submitted_at, in_contest)
     values ('cf', $1, $2, '2227', $3, 'C++20 (GCC 13-64)', now() - make_interval(secs => $4 * 86400), false)`,
    [id, problemId, verdict, daysAgo],
  );
}

interface QueueRow {
  problem_id: string;
  name: string;
  rating: number | null;
  wrong_attempts: number;
  last_verdict: string;
}

async function queue(tx: Transaction): Promise<QueueRow[]> {
  const { rows } = await tx.query<QueueRow>(
    `select problem_id, name, rating, wrong_attempts, last_verdict
     from public.cp_upsolve_queue order by last_attempt_at desc`,
  );
  return rows;
}

describe("cp_submissions.judged_on_pretests", () => {
  it("is false unless the sync says the verdict is on pretests", async () => {
    const flags = await asServer(async (tx) => {
      await submit(tx, 1, "2227A", "OK", 0);
      const { rows } = await tx.query<{ judged_on_pretests: boolean }>(
        "select judged_on_pretests from public.cp_submissions",
      );
      return rows.map((row) => row.judged_on_pretests);
    });
    expect(flags).toEqual([false]);
  });
});

describe("cp_solutions", () => {
  it("keeps a pending solution for a stored submission", async () => {
    const rows = await asServer(async (tx) => {
      await submit(tx, 10, "2227A", "OK", 0);
      await tx.query(
        `insert into public.cp_solutions (platform, submission_id, problem_id, language, code)
         values ('cf', 10, '2227A', 'cpp', 'int main() {}')`,
      );
      const { rows } = await tx.query<{ status: string; attempts: number; commit_sha: string | null }>(
        "select status, attempts, commit_sha from public.cp_solutions",
      );
      return rows;
    });
    expect(rows).toEqual([{ status: "pending", attempts: 0, commit_sha: null }]);
  });

  it("keeps code before its submission reaches cp_submissions", async () => {
    const rows = await asServer(async (tx) => {
      await tx.query(
        `insert into public.cp_solutions (platform, submission_id, problem_id, language, code)
         values ('cf', 404, '2227A', 'cpp', 'x')`,
      );
      const { rows } = await tx.query<{ status: string }>("select status from public.cp_solutions");
      return rows;
    });
    expect(rows).toEqual([{ status: "pending" }]);
  });

  it("refuses empty code and code over 64 KB", async () => {
    for (const code of ["", "x".repeat(65_537)]) {
      await expect(
        asServer(async (tx) => {
          await submit(tx, 11, "2227A", "OK", 0);
          await tx.query(
            `insert into public.cp_solutions (platform, submission_id, problem_id, language, code)
             values ('cf', 11, '2227A', 'cpp', $1)`,
            [code],
          );
        }),
      ).rejects.toThrow(/check constraint/);
    }
  });

  it("marks a row committed only with its path, commit and time", async () => {
    const insertCommitted = (fields: string, values: string) =>
      asServer(async (tx) => {
        await submit(tx, 12, "2227A", "OK", 0);
        await tx.exec(
          `insert into public.cp_solutions (platform, submission_id, problem_id, language, code, status${fields})
           values ('cf', 12, '2227A', 'cpp', 'x', 'committed'${values})`,
        );
      });

    await expect(insertCommitted(", commit_sha", `, '${SHA}'`)).rejects.toThrow(/check constraint/);
    await expect(
      insertCommitted(
        ", github_path, commit_sha, commit_url, committed_at",
        `, 'codeforces/2227/A.cpp', '${SHA}', 'https://github.com/o/r/commit/${SHA}', now()`,
      ),
    ).resolves.toBeUndefined();
  });

  it("refuses a pending row that claims a commit", async () => {
    await expect(
      asServer(async (tx) => {
        await submit(tx, 13, "2227A", "OK", 0);
        await tx.exec(
          `insert into public.cp_solutions (platform, submission_id, problem_id, language, code, commit_sha)
           values ('cf', 13, '2227A', 'cpp', 'x', '${SHA}')`,
        );
      }),
    ).rejects.toThrow(/check constraint/);
  });

  it.each(["codeforces/2227/A b.cpp", "codeforces/../A.cpp", "../A.cpp", "codeforces/./A.cpp"])(
    "refuses %s as a path in the repo",
    async (path) => {
      await expect(
        asServer(async (tx) => {
          await submit(tx, 14, "2227A", "OK", 0);
          await tx.query(
            `insert into public.cp_solutions (platform, submission_id, problem_id, language, code, github_path)
             values ('cf', 14, '2227A', 'cpp', 'x', $1)`,
            [path],
          );
        }),
      ).rejects.toThrow(/check constraint/);
    },
  );

  it("takes the paths the dashboard writes", async () => {
    const paths = await asServer(async (tx) => {
      await submit(tx, 16, "2227A", "OK", 0);
      for (const [id, path] of [
        [16, "codeforces/2227/A.cpp"],
        [404, "codeforces/gym/102035/A1.py"],
      ] as const) {
        await tx.query(
          `insert into public.cp_solutions (platform, submission_id, problem_id, language, code, github_path)
           values ('cf', $1, '2227A', 'cpp', 'x', $2)`,
          [id, path],
        );
      }
      const { rows } = await tx.query<{ github_path: string }>("select github_path from public.cp_solutions order by 1");
      return rows.map((row) => row.github_path);
    });
    expect(paths).toEqual(["codeforces/2227/A.cpp", "codeforces/gym/102035/A1.py"]);
  });

  it("lets only one claim hold a row until its lease runs out", async () => {
    const claims = await asServer(async (tx) => {
      await submit(tx, 15, "2227A", "OK", 0);
      await tx.exec(
        `insert into public.cp_solutions (platform, submission_id, problem_id, language, code)
         values ('cf', 15, '2227A', 'cpp', 'x')`,
      );
      // The claim the store makes: free, or its lease is over.
      const claim = async () => {
        const { rows } = await tx.query(
          `update public.cp_solutions set claimed_until = now() + interval '1 minute'
           where submission_id = 15 and status = 'pending'
             and (claimed_until is null or claimed_until < now())
           returning submission_id`,
        );
        return rows.length;
      };
      return [await claim(), await claim()];
    });
    expect(claims).toEqual([1, 0]);
  });
});

describe("cp_upsolve_queue", () => {
  it("lists problems tried and not solved, newest attempt first", async () => {
    const rows = await asServer(async (tx) => {
      await submit(tx, 20, "2227A", "WRONG_ANSWER", 3);
      await submit(tx, 21, "2227A", "TIME_LIMIT_EXCEEDED", 2);
      await submit(tx, 22, "2227B", "RUNTIME_ERROR", 1);
      return queue(tx);
    });
    expect(rows).toEqual([
      { problem_id: "2227B", name: "Two Piles", rating: 1300, wrong_attempts: 1, last_verdict: "RUNTIME_ERROR" },
      { problem_id: "2227A", name: "Lucky Tickets", rating: 1000, wrong_attempts: 2, last_verdict: "TIME_LIMIT_EXCEEDED" },
    ]);
  });

  it("drops a problem once it has an Accepted", async () => {
    const rows = await asServer(async (tx) => {
      await submit(tx, 30, "2227A", "WRONG_ANSWER", 2);
      await submit(tx, 31, "2227A", "OK", 1);
      return queue(tx);
    });
    expect(rows).toEqual([]);
  });

  it("doesn't count compile errors, skipped or still-testing submissions as tries", async () => {
    const rows = await asServer(async (tx) => {
      await submit(tx, 40, "2227A", "COMPILATION_ERROR", 1);
      await submit(tx, 41, "2227B", "SKIPPED", 1);
      await submit(tx, 42, "2227C", "TESTING", 0);
      await submit(tx, 43, "2227D", "COMPILATION_ERROR", 2);
      await submit(tx, 44, "2227D", "WRONG_ANSWER", 1);
      return queue(tx);
    });
    expect(rows.map((row) => [row.problem_id, row.wrong_attempts])).toEqual([["2227D", 1]]);
  });

  it("keeps a problem whose rating Codeforces hasn't set", async () => {
    const rows = await asServer(async (tx) => {
      await submit(tx, 45, "2227C", "WRONG_ANSWER", 1);
      return queue(tx);
    });
    expect(rows).toEqual([
      { problem_id: "2227C", name: "Paths", rating: null, wrong_attempts: 1, last_verdict: "WRONG_ANSWER" },
    ]);
  });

  it("leaves out problems whose last try is over 60 days old", async () => {
    const rows = await asServer(async (tx) => {
      await submit(tx, 50, "2227A", "WRONG_ANSWER", 61);
      await submit(tx, 51, "2227B", "WRONG_ANSWER", 70);
      await submit(tx, 52, "2227B", "WRONG_ANSWER", 59);
      return queue(tx);
    });
    expect(rows.map((row) => [row.problem_id, row.wrong_attempts])).toEqual([["2227B", 2]]);
  });

  it("hides a dismissed problem until a wrong attempt made after the dismissal", async () => {
    const [afterDismiss, afterRetry] = await asServer(async (tx) => {
      await submit(tx, 60, "2227A", "WRONG_ANSWER", 2);
      await tx.exec(
        "insert into public.cp_upsolve_dismissals (platform, problem_id, dismissed_at) values ('cf', '2227A', now() - interval '1 day')",
      );
      const hidden = await queue(tx);
      await submit(tx, 61, "2227A", "WRONG_ANSWER", 0);
      return [hidden, await queue(tx)];
    });
    expect(afterDismiss).toEqual([]);
    expect(afterRetry.map((row) => [row.problem_id, row.wrong_attempts])).toEqual([["2227A", 2]]);
  });
});
