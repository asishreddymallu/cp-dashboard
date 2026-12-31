import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asRole, createTestDatabase } from "./pglite";

/*
 * The milestone 8 objects: the problem browser's function, round types, the
 * pick candidates and the two views. Written as postgres (RLS off) except
 * where a test says who is asking; rls.test.ts checks every relation.
 */
const OWNER = "6f1c2a9e-4b7d-4c3e-9a1f-0d2e3c4b5a61";
const STRANGER = "0b9e8d7c-6a5f-4e3d-8c2b-1a0f9e8d7c6b";

const url = (id: string) => `'https://codeforces.com/problemset/problem/${id}'`;

const SEED = `
  insert into public.app_owner (user_id) values ('${OWNER}');

  insert into public.cp_contests (platform, contest_id, name, phase, start_at, duration_s) values
    ('cf', '100', 'Codeforces Round 1 (Div. 2)', 'FINISHED', '2020-01-01T10:00:00Z', 7200),
    ('cf', '101', 'Codeforces Round 2 (Div. 1)', 'FINISHED', '2020-02-01T10:00:00Z', 7200),
    ('cf', '102', 'Educational Codeforces Round 5 (Rated for Div. 2)', 'FINISHED', '2020-03-01T10:00:00Z', 7200),
    ('cf', '103', 'Codeforces Round 3 (Div. 1 + Div. 2)', 'FINISHED', '2020-04-01T10:00:00Z', 7200),
    ('cf', '105', 'Good Bye 2020', 'FINISHED', '2020-12-30T10:00:00Z', 10800),
    ('cf', '106', 'Codeforces Round 9 (Div. 2)', 'FINISHED', now() - interval '10 days', 7200),
    ('cf', '108', 'Codeforces Round 11 (Div. 3)', 'FINISHED', '2021-02-01T10:00:00Z', 8400),
    ('cf', '109', 'Codeforces Round 12 (Div. 4)', 'FINISHED', '2021-03-01T10:00:00Z', 8400);

  insert into public.cp_problems
    (platform, problem_id, contest_id, problem_index, name, rating, tags, solved_count, url)
  values
    ('cf', '100A', '100', 'A', 'Alpha', 800, '{math,greedy}', 50000, ${url("100/A")}),
    ('cf', '100B', '100', 'B', 'Beta', 1200, '{math,dp}', 30000, ${url("100/B")}),
    ('cf', '101A', '101', 'A', 'Gamma 100% done', 1500, '{dp}', 20000, ${url("101/A")}),
    ('cf', '101B', '101', 'B', 'Delta_underscore', 1500, '{graphs,dp}', 8000, ${url("101/B")}),
    ('cf', '102A', '102', 'A', 'Epsilon', 1700, '{greedy}', 5000, ${url("102/A")}),
    ('cf', '102B', '102', 'B', 'Zeta', null, '{math}', 1000, ${url("102/B")}),
    ('cf', '103A', '103', 'A', 'Eta', 2000, '{graphs}', 400, ${url("103/A")}),
    ('cf', '105A', '105', 'A', 'Theta', 1600, '{*special,math}', 9000, ${url("105/A")}),
    ('cf', '106A', '106', 'A', 'Iota recent', 1600, '{dp}', 12000, ${url("106/A")}),
    ('cf', '107A', '107', 'A', 'Kappa no tags', 1800, '{}', 7000, ${url("107/A")}),
    ('cf', '108A', '108', 'A', 'Lambda', 1400, '{implementation}', 60000, ${url("108/A")}),
    ('cf', '109A', '109', 'A', 'Mu', 800, '{implementation}', 90000, ${url("109/A")}),
    ('cf', 'acmsguru-100', null, null, 'Not a contest problem', 1000, '{math}', 100, 'https://codeforces.com/problemsets/acmsguru/problem/99999/100');

  insert into public.cp_submissions
    (platform, submission_id, problem_id, verdict, language, submitted_at, in_contest)
  values
    ('cf', 1, '100A', 'WRONG_ANSWER', 'C++20', '2026-12-01T10:00:00Z', false),
    ('cf', 2, '100A', 'OK', 'C++20', '2026-12-01T10:05:00Z', false),
    ('cf', 3, '100B', 'WRONG_ANSWER', 'C++20', now() - interval '5 days', false),
    ('cf', 4, '101A', 'COMPILATION_ERROR', 'C++20', '2026-12-02T10:00:00Z', false),
    ('cf', 5, '101B', 'SKIPPED', 'C++20', '2026-12-02T10:00:00Z', false),
    ('cf', 6, '102A', 'OK', 'C++20', '2026-12-10T10:00:00Z', false),
    ('cf', 7, '103A', 'TESTING', 'C++20', '2026-12-11T10:00:00Z', false);
`;

let db: PGlite;

beforeAll(async () => {
  db = await createTestDatabase();
  await db.exec(SEED);
});

interface Browse {
  min?: number | null;
  max?: number | null;
  tags?: string[] | null;
  match?: string | null;
  status?: string | null;
  round?: string | null;
  idPrefix?: string | null;
  namePart?: string | null;
  sort?: string;
  desc?: boolean;
  limit?: number;
  offset?: number;
}

interface BrowseRow {
  problem_id: string;
  name: string;
  rating: number | null;
  tags: string[];
  solved_count: number | null;
  status: string;
  wrong_before_solve: number | null;
  round_type: string;
  total: number;
}

/** cp_browse_problems as the owner, with every filter off unless given. */
async function browse(args: Browse = {}): Promise<BrowseRow[]> {
  const { rows } = await asRole(db, "authenticated", OWNER, (tx) =>
    tx.query<BrowseRow>(
      `select * from public.cp_browse_problems($1::int, $2::int, $3::text[], $4, $5, $6, $7, $8, $9, $10::boolean, $11::int, $12::int)`,
      [
        args.min ?? null,
        args.max ?? null,
        args.tags ?? null,
        args.match ?? null,
        args.status ?? null,
        args.round ?? null,
        args.idPrefix ?? null,
        args.namePart ?? null,
        args.sort ?? "rating",
        args.desc ?? false,
        args.limit ?? 50,
        args.offset ?? 0,
      ],
    ),
  );
  return rows;
}
const ids = (rows: BrowseRow[]) => rows.map((row) => row.problem_id);

describe("cp_round_type", () => {
  it.each([
    ["Codeforces Round 1143 (Div. 3)", "div3"],
    ["Codeforces Round 12 (Div. 4)", "div4"],
    ["Codeforces Round 5 (Div. 2)", "div2"],
    ["Codeforces Round 2 (Div. 1)", "div1"],
    ["Codeforces Round 1092 (Unrated, Div. 1, Based on Some Olympiad)", "div1"],
    ["Codeforces Round 3 (Div. 1 + Div. 2)", "div12"],
    ["Codeforces Round 3 (Div. 1 + Div.2)", "div12"],
    ["Educational Codeforces Round 197 (Rated for Div. 2)", "edu"],
    ["Codeforces Global Round 31", "global"],
    ["Good Bye 2026", "other"],
    ["Kotlin Heroes: Episode 15", "other"],
    ["2026-2027 ICPC, NERC, Northern Eurasia Finals (Unrated, Online Mirror)", "other"],
  ])("calls %s %s", async (name, type) => {
    const { rows } = await db.query<{ t: string }>("select public.cp_round_type($1) as t", [name]);
    expect(rows[0]?.t).toBe(type);
  });

  it("calls a problem with no contest row other", async () => {
    const { rows } = await db.query<{ t: string }>("select public.cp_round_type(null) as t");
    expect(rows[0]?.t).toBe("other");
  });
});

describe("cp_browse_problems", () => {
  it("lists contest problems only, each row carrying how many match", async () => {
    const rows = await browse();

    expect(ids(rows).sort()).toEqual(
      ["100A", "100B", "101A", "101B", "102A", "102B", "103A", "105A", "106A", "107A", "108A", "109A"],
    );
    expect(new Set(rows.map((row) => row.total))).toEqual(new Set([12]));
  });

  it("gives your status: solved, tried, or untried (a compile error, a skipped run or one still queued isn't a try)", async () => {
    const rows = await browse();
    const status = Object.fromEntries(rows.map((row) => [row.problem_id, row.status]));

    expect(status).toMatchObject({
      "100A": "solved",
      "102A": "solved",
      "100B": "tried",
      "101A": "untried",
      "101B": "untried",
      "103A": "untried",
      "106A": "untried",
    });
    expect(rows.find((row) => row.problem_id === "100A")?.wrong_before_solve).toBe(1);
  });

  it("filters by rating range, leaving the unrated out once a bound is set", async () => {
    expect(ids(await browse({ min: 1500, max: 1700 }))).toEqual(["101A", "101B", "106A", "105A", "102A"]);
    expect(ids(await browse({ max: 800 })).sort()).toEqual(["100A", "109A"]);
    expect(ids(await browse({ min: 0 }))).not.toContain("102B");
    expect(ids(await browse())).toContain("102B");
  });

  it("filters by tags, any of them or all of them", async () => {
    expect(ids(await browse({ tags: ["dp", "graphs"], match: "any" })).sort()).toEqual(
      ["100B", "101A", "101B", "103A", "106A"],
    );
    expect(ids(await browse({ tags: ["dp", "graphs"], match: "all" }))).toEqual(["101B"]);
    expect(ids(await browse({ tags: [] })).length).toBe(12);
  });

  it("filters by status, with unsolved meaning tried or untried", async () => {
    expect(ids(await browse({ status: "solved" })).sort()).toEqual(["100A", "102A"]);
    expect(ids(await browse({ status: "tried" }))).toEqual(["100B"]);
    expect(ids(await browse({ status: "untried" }))).not.toContain("100B");
    const unsolved = ids(await browse({ status: "unsolved" }));
    expect(unsolved).toContain("100B");
    expect(unsolved).toContain("101A");
    expect(unsolved).not.toContain("100A");
    expect(unsolved.length).toBe(10);
  });

  it("filters by the round's type, from its name", async () => {
    expect(ids(await browse({ round: "edu" })).sort()).toEqual(["102A", "102B"]);
    expect(ids(await browse({ round: "div12" }))).toEqual(["103A"]);
    expect(ids(await browse({ round: "div1" })).sort()).toEqual(["101A", "101B"]);
    expect(ids(await browse({ round: "div3" }))).toEqual(["108A"]);
    expect(ids(await browse({ round: "other" })).sort()).toEqual(["105A", "107A"]);
  });

  it("searches an id's start or a name's part, in any case, with % and _ taken literally", async () => {
    expect(ids(await browse({ idPrefix: "101" })).sort()).toEqual(["101A", "101B"]);
    expect(ids(await browse({ idPrefix: "102a" }))).toEqual(["102A"]);
    expect(ids(await browse({ namePart: "epsilon" }))).toEqual(["102A"]);
    expect(ids(await browse({ namePart: "100%" }))).toEqual(["101A"]);
    expect(ids(await browse({ namePart: "_" }))).toEqual(["101B"]);
    expect(ids(await browse({ namePart: "%" }))).toEqual(["101A"]);
    // Both given: a match on either counts, as "1985" is an id and may be in a name.
    expect(ids(await browse({ idPrefix: "102", namePart: "Gamma" })).sort()).toEqual(["101A", "102A", "102B"]);
  });

  it("sorts by rating, newest round or most solved, either way, the unrated last", async () => {
    expect(ids(await browse({ sort: "rating" })).slice(0, 4)).toEqual(["109A", "100A", "100B", "108A"]);
    expect(ids(await browse({ sort: "rating", desc: true })).slice(0, 3)).toEqual(["103A", "107A", "102A"]);
    expect(ids(await browse({ sort: "rating" })).at(-1)).toBe("102B");
    expect(ids(await browse({ sort: "rating", desc: true })).at(-1)).toBe("102B");
    expect(ids(await browse({ sort: "solved", desc: true })).slice(0, 3)).toEqual(["109A", "108A", "100A"]);
    expect(ids(await browse({ sort: "solved" })).slice(0, 2)).toEqual(["103A", "102B"]);
    expect(ids(await browse({ sort: "newest", desc: true })).slice(0, 4)).toEqual(["109A", "108A", "107A", "106A"]);
    expect(ids(await browse({ sort: "newest" })).slice(0, 3)).toEqual(["100A", "100B", "101A"]);
  });

  it("breaks ties by most solved, then newest, so pages never overlap", async () => {
    // 101A and 101B are both rated 1500: the one more people solved comes first.
    const order = ids(await browse({ sort: "rating" }));
    expect(order.indexOf("101A")).toBeLessThan(order.indexOf("101B"));
  });

  it("pages, with the total the same on every page, and keeps a page within 1 to 100 rows", async () => {
    const first = await browse({ limit: 5, offset: 0 });
    const second = await browse({ limit: 5, offset: 5 });
    const all = ids(await browse());

    expect([...ids(first), ...ids(second)]).toEqual(all.slice(0, 10));
    expect(new Set([...first, ...second].map((row) => row.total))).toEqual(new Set([12]));
    expect((await browse({ limit: 0 })).length).toBe(1);
    expect((await browse({ limit: 1000 })).length).toBe(12);
    expect(ids(await browse({ limit: 3, offset: -4 }))).toEqual(all.slice(0, 3));
    expect(await browse({ offset: 100 })).toEqual([]);
  });

  it("counts the matches, not the page", async () => {
    const rows = await browse({ tags: ["math"], limit: 2 });

    expect(rows).toHaveLength(2);
    expect(rows[0]?.total).toBe(4);
  });

  it("shows nothing to someone who isn't the owner, and nobody signed out may call it", async () => {
    const stranger = await asRole(db, "authenticated", STRANGER, (tx) =>
      tx.query("select * from public.cp_browse_problems(null, null, null, null, null, null, null, null, 'rating', false, 50, 0)"),
    );
    expect(stranger.rows).toEqual([]);
    await expect(
      asRole(db, "anon", null, (tx) =>
        tx.query("select * from public.cp_browse_problems(null, null, null, null, null, null, null, null, 'rating', false, 50, 0)"),
      ),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("cp_problem_tag_counts and cp_tag_practice", () => {
  it("counts the problems with each tag, contest problems only", async () => {
    const { rows } = await db.query<{ tag: string; problems: number }>(
      "select tag, problems from public.cp_problem_tag_counts where platform = 'cf' order by tag",
    );

    expect(Object.fromEntries(rows.map((row) => [row.tag, row.problems]))).toMatchObject({
      math: 4,
      dp: 4,
      graphs: 2,
      "*special": 1,
    });
  });

  it("says when you last attempted a problem with each tag, leaving out compile errors, skipped runs, runs still queued and *special", async () => {
    const { rows } = await db.query<{ tag: string; last_attempted_at: Date }>(
      "select tag, last_attempted_at from public.cp_tag_practice where platform = 'cf' order by tag",
    );

    expect(rows.map((row) => row.tag)).toEqual(["dp", "greedy", "math"]);
    const greedy = rows.find((row) => row.tag === "greedy")?.last_attempted_at;
    expect(greedy).toEqual(new Date("2026-12-10T10:00:00Z"));
    const { rows: later } = await db.query<{ same: boolean }>(
      `select (select last_attempted_at from public.cp_tag_practice where tag = 'math')
            = (select submitted_at from public.cp_submissions where submission_id = 3) as same`,
    );
    expect(later[0]?.same).toBe(true);
  });
});

describe("cp_pick_candidates", () => {
  const candidates = async (min: number, max: number, minSolved: number, recentDays: number) => {
    const { rows } = await asRole(db, "authenticated", OWNER, (tx) =>
      tx.query<{ problem_id: string }>(
        "select problem_id from public.cp_pick_candidates($1, $2, $3, $4) order by problem_id",
        [min, max, minSolved, recentDays],
      ),
    );
    return rows.map((row) => row.problem_id);
  };

  it("offers rated, tagged, unsolved problems in the range that aren't on the upsolve queue", async () => {
    // 100B was tried 5 days ago, so it's on the queue; 102A is solved; 105A is *special;
    // 106A is from a round that ended 10 days ago; 102B is unrated; 107A has no tags.
    expect(await candidates(1000, 2000, 1000, 30)).toEqual(["101A", "101B", "108A"]);
  });

  it("keeps a floor on how many people solved it", async () => {
    expect(await candidates(1000, 2000, 1000, 30)).not.toContain("103A");
    expect(await candidates(1000, 2000, 100, 30)).toContain("103A");
  });

  it("leaves out a round that ended less than the given days ago, and takes it once it's older", async () => {
    expect(await candidates(1500, 1700, 1000, 30)).not.toContain("106A");
    expect(await candidates(1500, 1700, 1000, 5)).toContain("106A");
  });

  it("offers nothing to a stranger", async () => {
    const { rows } = await asRole(db, "authenticated", STRANGER, (tx) =>
      tx.query("select * from public.cp_pick_candidates(0, 4000, 0, 0)"),
    );
    expect(rows).toEqual([]);
  });
});

describe("cp_daily_picks", () => {
  const PICK = `insert into public.cp_daily_picks (day, slot, problem_id, kind, tag, reason)
    values ('2026-12-31', 1, '101A', 'weak', 'dp', 'dp at 1500: one of your weakest cells (3 of 5 solved)')`;

  it("keeps one row per slot and attempt, so two requests making the same day can't both win", async () => {
    await db.exec(PICK);
    await expect(db.exec(PICK)).rejects.toThrow(/duplicate key/);
    await db.exec(
      `insert into public.cp_daily_picks (day, slot, attempt, problem_id, kind, tag, reason, state)
       values ('2026-12-31', 1, 2, '101B', 'weak', 'dp', 'x', 'shown')`,
    );
  });

  it("holds only the four slots and the three states", async () => {
    await expect(
      db.exec(`insert into public.cp_daily_picks (day, slot, problem_id, kind, tag, reason) values ('2026-12-31', 5, '101A', 'weak', 'dp', 'x')`),
    ).rejects.toThrow(/check/);
    await expect(
      db.exec(`insert into public.cp_daily_picks (day, slot, problem_id, kind, tag, reason, state) values ('2026-12-30', 1, '101A', 'weak', 'dp', 'x', 'done')`),
    ).rejects.toThrow(/check/);
  });
});
