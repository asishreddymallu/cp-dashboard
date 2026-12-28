import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from "vitest";
import { jsonResponse, textResponse } from "@/test/fake-fetch";
import { on, refused, sent, supabaseWith, type Route } from "@/test/supabase-fake";
import { loadActivity, loadRatingHistory, loadSolvedByRating, loadTagGrid } from "./load";

// Friday 25 December 2026, 16:00 in India.
const NOW = Date.parse("2026-12-25T10:30:00.000Z");

const UNEXPECTED = "Supabase returned them in an unexpected shape.";

let consoleError: MockInstance<typeof console.error>;

beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

/** Answers GETs to `table` a page at a time from `rows`, as PostgREST does with offset and limit. */
function paged(table: string, rows: readonly unknown[], refuseFrom = Number.POSITIVE_INFINITY): Route {
  return (url, init) => {
    const { pathname, searchParams } = new URL(url);
    if ((init?.method ?? "GET") !== "GET" || pathname !== `/rest/v1/${table}`) return undefined;
    const offset = Number(searchParams.get("offset") ?? "0");
    if (offset >= refuseFrom) return refused("canceling statement due to statement timeout", 500, "57014")();
    const limit = Number(searchParams.get("limit") ?? String(rows.length));
    return jsonResponse(rows.slice(offset, offset + limit));
  };
}

/** Every request `fake` recorded to `table`. */
function requestsTo(fake: Parameters<typeof sent>[0], table: string) {
  return fake.calls.map((_, index) => sent(fake, index)).filter((request) => request.table === table);
}

describe("loadRatingHistory", () => {
  const ROW = {
    contest_id: "2100",
    contest_name: "Codeforces Round 1000 (Div. 2)",
    rank: 1204,
    old_rating: 1450,
    new_rating: 1579,
    rated_at: "2026-05-12T17:05:00+00:00",
  };

  test("reads the Codeforces rating changes oldest first and builds the history", async () => {
    const { supabase, fake } = supabaseWith(paged("cp_rating_changes", [ROW]));

    const load = await loadRatingHistory(supabase);

    expect(load).toMatchObject({
      ok: true,
      data: { current: { contestId: "2100", rating: 1579, change: 129, place: 1204 } },
    });
    const [request] = requestsTo(fake, "cp_rating_changes");
    expect(request?.params.get("select")).toBe(
      "contest_id,contest_name,rank,old_rating,new_rating,rated_at",
    );
    expect(request?.params.get("platform")).toBe("eq.cf");
    expect(request?.params.get("order")).toBe("rated_at.asc,contest_id.asc");
    expect(request?.params.get("offset")).toBe("0");
    expect(request?.params.get("limit")).toBe("1000");
  });

  test("has no history before the first rated contest", async () => {
    const { supabase } = supabaseWith(paged("cp_rating_changes", []));

    await expect(loadRatingHistory(supabase)).resolves.toEqual({ ok: true, data: null });
  });

  test("says why Supabase refused, and logs it", async () => {
    const { supabase } = supabaseWith(
      on("GET", "cp_rating_changes", refused("permission denied for table cp_rating_changes")),
    );

    await expect(loadRatingHistory(supabase)).resolves.toEqual({
      ok: false,
      error: "Couldn't read the rating history: permission denied for table cp_rating_changes",
    });
    expect(consoleError).toHaveBeenCalledWith(
      "[analytics] reading the rating history failed:",
      "permission denied for table cp_rating_changes",
    );
  });

  test("turns down a change that isn't dated, and logs which field was wrong", async () => {
    const { supabase } = supabaseWith(paged("cp_rating_changes", [{ ...ROW, rated_at: "yesterday" }]));

    await expect(loadRatingHistory(supabase)).resolves.toEqual({
      ok: false,
      error: `Couldn't read the rating history: ${UNEXPECTED}`,
    });
    expect(consoleError).toHaveBeenCalledWith(
      "[analytics] reading the rating history failed:",
      UNEXPECTED,
      expect.stringContaining("rated_at"),
    );
  });
});

describe("loadTagGrid", () => {
  const statRows = (count: number) =>
    Array.from({ length: count }, (_, n) => ({
      tag: `tag ${String(n).padStart(4, "0")}`,
      rating: 800,
      attempted: 1,
      solved: 1,
      wrong_before_solve: 0,
    }));
  const unrated = (attempted: number) =>
    on("GET", "cp_solved_by_rating", () => jsonResponse([{ attempted }]));
  const untagged = (problemIds: readonly string[]) =>
    paged(
      "cp_problem_attempts",
      problemIds.map((problem_id) => ({ problem_id })),
    );

  test("reads every tag and band a page at a time, and how many problems it leaves out", async () => {
    const { supabase, fake } = supabaseWith(
      paged("cp_tag_rating_stats", statRows(1005)),
      unrated(6),
      untagged(["1431A", "1571A"]),
    );

    const load = await loadTagGrid(supabase);

    expect(load.ok && load.data.rows).toHaveLength(1005);
    expect(load.ok && load.data.unrated).toBe(6);
    expect(load.ok && load.data.untagged).toBe(2);

    const pages = requestsTo(fake, "cp_tag_rating_stats");
    expect(pages.map((page) => page.params.get("offset"))).toEqual(["0", "1000"]);
    for (const page of pages) {
      expect(page.params.get("select")).toBe("tag,rating,attempted,solved,wrong_before_solve");
      expect(page.params.get("platform")).toBe("eq.cf");
      expect(page.params.get("order")).toBe("tag.asc,rating.asc");
      expect(page.params.get("limit")).toBe("1000");
    }

    const [unratedRequest] = requestsTo(fake, "cp_solved_by_rating");
    expect(unratedRequest?.params.get("select")).toBe("attempted");
    expect(unratedRequest?.params.get("platform")).toBe("eq.cf");
    expect(unratedRequest?.params.get("rating")).toBe("is.null");

    // Rated problems whose only tag, if any, is *special: the grid has no row for them.
    const [untaggedRequest] = requestsTo(fake, "cp_problem_attempts");
    expect(untaggedRequest?.params.get("select")).toBe("problem_id");
    expect(untaggedRequest?.params.get("platform")).toBe("eq.cf");
    expect(untaggedRequest?.params.get("rating")).toBe("not.is.null");
    expect(untaggedRequest?.params.get("tags")).toBe("cd.{*special}");
    expect(untaggedRequest?.params.get("order")).toBe("problem_id.asc");
  });

  test("leaves out no unrated problems when there's no unrated row", async () => {
    const { supabase } = supabaseWith(
      paged("cp_tag_rating_stats", statRows(2)),
      on("GET", "cp_solved_by_rating", () => jsonResponse([])),
      untagged([]),
    );

    const load = await loadTagGrid(supabase);

    expect(load).toMatchObject({ ok: true, data: { unrated: 0, untagged: 0 } });
  });

  test("says why the count of problems with no topic tag was refused", async () => {
    const { supabase } = supabaseWith(
      paged("cp_tag_rating_stats", statRows(2)),
      unrated(0),
      on("GET", "cp_problem_attempts", refused("permission denied for view cp_problem_attempts")),
    );

    await expect(loadTagGrid(supabase)).resolves.toEqual({
      ok: false,
      error: "Couldn't read the tag and rating stats: permission denied for view cp_problem_attempts",
    });
  });

  test("says why a later page was refused", async () => {
    const { supabase } = supabaseWith(
      paged("cp_tag_rating_stats", statRows(1005), 1000),
      unrated(0),
      untagged([]),
    );

    await expect(loadTagGrid(supabase)).resolves.toEqual({
      ok: false,
      error: "Couldn't read the tag and rating stats: canceling statement due to statement timeout",
    });
  });

  test("says why the unrated count was refused", async () => {
    const { supabase } = supabaseWith(
      paged("cp_tag_rating_stats", statRows(2)),
      on("GET", "cp_solved_by_rating", refused("permission denied for view cp_solved_by_rating")),
      untagged([]),
    );

    await expect(loadTagGrid(supabase)).resolves.toEqual({
      ok: false,
      error: "Couldn't read the tag and rating stats: permission denied for view cp_solved_by_rating",
    });
  });

  test("turns down counts that aren't whole numbers", async () => {
    const { supabase } = supabaseWith(
      paged("cp_tag_rating_stats", [{ ...statRows(1)[0], solved: 0.5 }]),
      unrated(0),
      untagged([]),
    );

    await expect(loadTagGrid(supabase)).resolves.toEqual({
      ok: false,
      error: `Couldn't read the tag and rating stats: ${UNEXPECTED}`,
    });
  });
});

describe("loadSolvedByRating", () => {
  test("reads the problems solved at each rating and builds the histogram", async () => {
    const { supabase, fake } = supabaseWith(
      on("GET", "cp_solved_by_rating", () =>
        jsonResponse([
          { rating: 800, attempted: 3, solved: 2 },
          { rating: 1000, attempted: 1, solved: 1 },
          { rating: null, attempted: 2, solved: 1 },
        ]),
      ),
    );

    const load = await loadSolvedByRating(supabase);

    expect(load).toMatchObject({ ok: true, data: { rated: 3, unrated: 1 } });
    expect(load.ok && load.data.bars.map(({ rating, solved }) => [rating, solved])).toEqual([
      [800, 2],
      [900, 0],
      [1000, 1],
    ]);
    const request = sent(fake, 0);
    expect(request.params.get("select")).toBe("rating,attempted,solved");
    expect(request.params.get("platform")).toBe("eq.cf");
  });

  test("says why Supabase refused", async () => {
    const { supabase } = supabaseWith(
      on("GET", "cp_solved_by_rating", refused('relation "public.cp_solved_by_rating" does not exist', 404, "42P01")),
    );

    await expect(loadSolvedByRating(supabase)).resolves.toEqual({
      ok: false,
      error: 'Couldn\'t read the solves by rating: relation "public.cp_solved_by_rating" does not exist',
    });
  });

  test("turns down a rating that isn't a number", async () => {
    const { supabase } = supabaseWith(
      on("GET", "cp_solved_by_rating", () => jsonResponse([{ rating: "800", attempted: 1, solved: 1 }])),
    );

    await expect(loadSolvedByRating(supabase)).resolves.toEqual({
      ok: false,
      error: `Couldn't read the solves by rating: ${UNEXPECTED}`,
    });
  });
});

describe("loadActivity", () => {
  test("reads each day's Accepted from the heatmap's first Monday on", async () => {
    const { supabase, fake } = supabaseWith(
      on("GET", "cp_daily_accepted", () => jsonResponse([{ day: "2026-12-24", accepted: 3 }])),
    );

    const load = await loadActivity(supabase, NOW);

    expect(load).toMatchObject({ ok: true, data: { total: 3, activeDays: 1 } });
    expect(load.ok && load.data.days).toHaveLength(52 * 7 + 5);
    const request = sent(fake, 0);
    expect(request.params.get("select")).toBe("day,accepted");
    expect(request.params.get("platform")).toBe("eq.cf");
    expect(request.params.get("day")).toBe("gte.2025-12-22");
    expect(request.params.get("order")).toBe("day.asc");
  });

  test("turns down a day that isn't an ISO date", async () => {
    const { supabase } = supabaseWith(
      on("GET", "cp_daily_accepted", () => jsonResponse([{ day: "24/12/2026", accepted: 3 }])),
    );

    await expect(loadActivity(supabase, NOW)).resolves.toEqual({
      ok: false,
      error: `Couldn't read the daily activity: ${UNEXPECTED}`,
    });
  });

  test("says the reply wasn't Supabase's when a gateway answers instead", async () => {
    const { supabase } = supabaseWith(
      on("GET", "cp_daily_accepted", () => textResponse("<html><body>Bad gateway</body></html>", 502)),
    );

    await expect(loadActivity(supabase, NOW)).resolves.toEqual({
      ok: false,
      error: "Couldn't read the daily activity: HTTP 502, not a Supabase reply",
    });
    expect(consoleError).toHaveBeenCalledWith(
      "[analytics] reading the daily activity failed:",
      "HTTP 502, not a Supabase reply",
    );
  });
});
