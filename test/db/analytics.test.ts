import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase } from "./pglite";

/*
 * The milestone 4 analytics views, read as postgres so only their arithmetic
 * is under test here; rls.test.ts checks who may read them.
 *
 * Times are UTC. India is UTC+5:30, so 18:30 UTC is midnight there.
 */
const SEED = `
  insert into public.cp_problems (platform, problem_id, name, rating, tags, url) values
    ('cf', '100A', 'Two tags', 800, '{math,greedy}', 'https://codeforces.com/contest/100/problem/A'),
    ('cf', '100B', 'Never solved', 1200, '{greedy}', 'https://codeforces.com/contest/100/problem/B'),
    ('cf', '100C', 'First try', 1200, '{greedy,dp}', 'https://codeforces.com/contest/100/problem/C'),
    ('cf', '100D', 'Not rated yet', null, '{dp}', 'https://codeforces.com/contest/100/problem/D'),
    ('cf', '100E', 'Hacked once', 1500, '{*special,implementation}', 'https://codeforces.com/contest/100/problem/E'),
    ('cf', '100F', 'Only skipped', 1600, '{}', 'https://codeforces.com/contest/100/problem/F'),
    ('cf', '100G', 'Queued, then a compilation error', 1600, '{math}', 'https://codeforces.com/contest/100/problem/G'),
    ('ac', 'abc300_a', 'N-choice question', null, '{}', 'https://atcoder.jp/contests/abc300/tasks/abc300_a');

  insert into public.cp_submissions
    (platform, submission_id, problem_id, verdict, language, submitted_at, in_contest)
  values
    -- 100A: a compilation error (not an attempt), two wrong tries, then Accepted
    -- at 23:59:59 India time on 20 Dec. A wrong try and a re-solve come after.
    ('cf', 1, '100A', 'COMPILATION_ERROR', 'C++20', '2026-12-20T10:00:00Z', false),
    ('cf', 2, '100A', 'WRONG_ANSWER', 'C++20', '2026-12-20T10:05:00Z', false),
    ('cf', 3, '100A', 'TIME_LIMIT_EXCEEDED', 'C++20', '2026-12-20T10:10:00Z', false),
    ('cf', 4, '100A', 'OK', 'C++20', '2026-12-20T18:29:59Z', false),
    ('cf', 5, '100A', 'OK', 'C++20', '2026-12-20T18:30:00Z', false),
    ('cf', 6, '100A', 'WRONG_ANSWER', 'C++20', '2026-12-21T01:00:00Z', false),
    -- 100B: two wrong tries, never solved
    ('cf', 7, '100B', 'WRONG_ANSWER', 'C++20', '2026-12-21T05:00:00Z', true),
    ('cf', 8, '100B', 'RUNTIME_ERROR', 'C++20', '2026-12-21T05:05:00Z', true),
    -- 100C: Accepted first time, 15:30 India time on 21 Dec
    ('cf', 9, '100C', 'OK', 'C++20', '2026-12-21T10:00:00Z', false),
    -- 100D: Accepted, but Codeforces hasn't rated it
    ('cf', 10, '100D', 'OK', 'C++20', '2026-12-22T00:00:00Z', false),
    -- 100E: hacked, then Accepted
    ('cf', 11, '100E', 'CHALLENGED', 'C++20', '2026-12-22T09:00:00Z', true),
    ('cf', 12, '100E', 'OK', 'C++20', '2026-12-22T09:30:00Z', false),
    -- 100F and 100G: nothing that counts as an attempt
    ('cf', 13, '100F', 'SKIPPED', 'C++20', '2026-12-23T09:00:00Z', true),
    ('cf', 14, '100G', 'TESTING', 'C++20', '2026-12-23T09:05:00Z', false),
    ('cf', 15, '100G', 'COMPILATION_ERROR', 'C++20', '2026-12-23T09:06:00Z', false),
    -- Another platform, the same India day as 100D
    ('ac', 16, 'abc300_a', 'OK', 'C++20', '2026-12-22T00:00:00Z', false);
`;

let db: PGlite;

beforeAll(async () => {
  db = await createTestDatabase();
  await db.exec(SEED);
}, 30_000);

interface ProblemAttemptRow {
  platform: string;
  problem_id: string;
  rating: number | null;
  tags: string[];
  solved_at: Date | null;
  wrong_before_solve: number;
}

describe("cp_problem_attempts", () => {
  it("has one row per attempted problem: its rating and tags, its first Accepted, and the wrong tries before it", async () => {
    const { rows } = await db.query<ProblemAttemptRow>(
      `select platform, problem_id, rating, tags, solved_at, wrong_before_solve
       from public.cp_problem_attempts order by platform, problem_id`,
    );
    expect(rows).toEqual([
      {
        platform: "ac",
        problem_id: "abc300_a",
        rating: null,
        tags: [],
        solved_at: new Date("2026-12-22T00:00:00Z"),
        wrong_before_solve: 0,
      },
      // The compilation error isn't a wrong try, and neither is the one after the solve.
      {
        platform: "cf",
        problem_id: "100A",
        rating: 800,
        tags: ["math", "greedy"],
        solved_at: new Date("2026-12-20T18:29:59Z"),
        wrong_before_solve: 2,
      },
      // Never solved: its wrong tries aren't "before Accepted".
      {
        platform: "cf",
        problem_id: "100B",
        rating: 1200,
        tags: ["greedy"],
        solved_at: null,
        wrong_before_solve: 0,
      },
      {
        platform: "cf",
        problem_id: "100C",
        rating: 1200,
        tags: ["greedy", "dp"],
        solved_at: new Date("2026-12-21T10:00:00Z"),
        wrong_before_solve: 0,
      },
      {
        platform: "cf",
        problem_id: "100D",
        rating: null,
        tags: ["dp"],
        solved_at: new Date("2026-12-22T00:00:00Z"),
        wrong_before_solve: 0,
      },
      // A hack counts as a wrong try.
      {
        platform: "cf",
        problem_id: "100E",
        rating: 1500,
        tags: ["*special", "implementation"],
        solved_at: new Date("2026-12-22T09:30:00Z"),
        wrong_before_solve: 1,
      },
      // 100F (only skipped) and 100G (queued, then a compilation error) weren't attempted.
    ]);
  });
});

interface TagRatingRow {
  platform: string;
  tag: string;
  rating: number;
  attempted: number;
  solved: number;
  wrong_before_solve: number;
}

async function tagRatingStats(): Promise<TagRatingRow[]> {
  const { rows } = await db.query<TagRatingRow>(
    `select platform, tag, rating, attempted, solved, wrong_before_solve
     from public.cp_tag_rating_stats order by platform, tag, rating`,
  );
  return rows;
}

describe("cp_tag_rating_stats", () => {
  it("counts the problems attempted and solved per tag and rating, and the wrong tries before each solve", async () => {
    expect(await tagRatingStats()).toEqual([
      { platform: "cf", tag: "dp", rating: 1200, attempted: 1, solved: 1, wrong_before_solve: 0 },
      { platform: "cf", tag: "greedy", rating: 800, attempted: 1, solved: 1, wrong_before_solve: 2 },
      { platform: "cf", tag: "greedy", rating: 1200, attempted: 2, solved: 1, wrong_before_solve: 0 },
      { platform: "cf", tag: "implementation", rating: 1500, attempted: 1, solved: 1, wrong_before_solve: 1 },
      { platform: "cf", tag: "math", rating: 800, attempted: 1, solved: 1, wrong_before_solve: 2 },
    ]);
  });

  it("counts a problem once under each of its tags", async () => {
    const rows = await tagRatingStats();
    const at800 = rows.filter((row) => row.rating === 800).map((row) => row.tag);
    expect(at800).toEqual(["greedy", "math"]);
  });

  it("doesn't count compilation errors, skipped or queued submissions as attempts", async () => {
    const rows = await tagRatingStats();
    // 100A's compilation error isn't a wrong try; 100F and 100G have no attempt at all.
    expect(rows.find((row) => row.tag === "math" && row.rating === 800)?.wrong_before_solve).toBe(2);
    expect(rows.some((row) => row.rating === 1600)).toBe(false);
  });

  it("leaves out problems Codeforces hasn't rated, and the *special tag", async () => {
    const rows = await tagRatingStats();
    expect(rows.filter((row) => row.tag === "dp").map((row) => row.rating)).toEqual([1200]);
    expect(rows.some((row) => row.tag === "*special")).toBe(false);
  });
});

describe("cp_solved_by_rating", () => {
  it("counts each attempted and solved problem once at its rating, with unrated ones under null", async () => {
    const { rows } = await db.query<{
      platform: string;
      rating: number | null;
      attempted: number;
      solved: number;
    }>(
      `select platform, rating, attempted, solved from public.cp_solved_by_rating
       order by platform, rating nulls last`,
    );
    expect(rows).toEqual([
      { platform: "ac", rating: null, attempted: 1, solved: 1 },
      { platform: "cf", rating: 800, attempted: 1, solved: 1 },
      // 100B was attempted but never solved.
      { platform: "cf", rating: 1200, attempted: 2, solved: 1 },
      { platform: "cf", rating: 1500, attempted: 1, solved: 1 },
      { platform: "cf", rating: null, attempted: 1, solved: 1 },
    ]);
  });
});

describe("cp_daily_accepted", () => {
  it("counts every Accepted per India-time day and platform, re-solves included", async () => {
    const { rows } = await db.query<{ platform: string; day: string; accepted: number }>(
      `select platform, day::text as day, accepted from public.cp_daily_accepted
       order by platform, day`,
    );
    expect(rows).toEqual([
      { platform: "ac", day: "2026-12-22", accepted: 1 },
      // 23:59:59 India time
      { platform: "cf", day: "2026-12-20", accepted: 1 },
      // 100A's re-solve at midnight India time, and 100C
      { platform: "cf", day: "2026-12-21", accepted: 2 },
      { platform: "cf", day: "2026-12-22", accepted: 2 },
    ]);
  });
});
