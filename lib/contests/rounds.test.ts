import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from "vitest";
import { jsonResponse } from "@/test/fake-fetch";
import { on, refused, sent, supabaseWith } from "@/test/supabase-fake";
import { LAST_ROUND_SHOWN_MS, loadPastRounds, pickLastRound, type PastRound } from "./rounds";

const NOW = Date.parse("2027-01-07T10:00:00.000Z");
const HOUR = 3_600_000;

function round(id: string, endAt: number, overrides: Record<string, unknown> = {}) {
  return {
    contest_id: id,
    name: `Round ${id}`,
    kind: "CF",
    phase: "FINISHED",
    start_at: new Date(endAt - 2 * HOUR).toISOString(),
    end_at: new Date(endAt).toISOString(),
    submitted: true,
    ...overrides,
  };
}

let consoleError: MockInstance<typeof console.error>;

beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

describe("loadPastRounds", () => {
  test("lists your ended rounds, newest first, with your rank, what you solved and the rating change", async () => {
    const { supabase, fake } = supabaseWith(
      on("GET", "cp_my_contests", () =>
        jsonResponse([round("2306", NOW - 36 * HOUR), round("2301", NOW - 8 * 24 * HOUR, { submitted: false })]),
      ),
      on("GET", "cp_contest_standings", () =>
        jsonResponse([
          {
            contest_id: "2306",
            rows: [
              { rank: 3, yours: false },
              { rank: 812, yours: true },
            ],
          },
          { contest_id: "2301", rows: [{ rank: 40, yours: false }] },
        ]),
      ),
      on("GET", "cp_rating_changes", () => jsonResponse([])),
      on("GET", "cp_submissions", () =>
        jsonResponse([
          { contest_id: "2306", problem_id: "2306A" },
          { contest_id: "2306", problem_id: "2306B" },
          { contest_id: "2306", problem_id: "2306A" },
        ]),
      ),
    );

    const load = await loadPastRounds(supabase, NOW);

    expect(load).toEqual({
      ok: true,
      rounds: [
        {
          contestId: "2306",
          name: "Round 2306",
          kind: "CF",
          startAt: NOW - 38 * HOUR,
          endAt: NOW - 36 * HOUR,
          phase: "FINISHED",
          submitted: true,
          standingsRank: 812,
          ratedRank: null,
          solved: 2,
          rating: null,
        },
        {
          contestId: "2301",
          name: "Round 2301",
          kind: "CF",
          startAt: NOW - 8 * 24 * HOUR - 2 * HOUR,
          endAt: NOW - 8 * 24 * HOUR,
          phase: "FINISHED",
          submitted: false,
          standingsRank: null,
          ratedRank: null,
          solved: 0,
          rating: null,
        },
      ],
    });
    const rounds = sent(fake, 0).params;
    expect([rounds.get("end_at"), rounds.get("order"), rounds.get("limit")]).toEqual([
      `lte.${new Date(NOW).toISOString()}`,
      "end_at.desc",
      "10",
    ]);
    const submissions = fake.calls.map((call) => new URL(call.url)).find((url) => url.pathname.endsWith("cp_submissions"));
    expect([submissions?.searchParams.get("in_contest"), submissions?.searchParams.get("verdict")]).toEqual([
      "eq.true",
      "eq.OK",
    ]);
  });

  test("keeps your place in the standings and the rank you were rated at apart, whichever differs", async () => {
    const { supabase } = supabaseWith(
      on("GET", "cp_my_contests", () => jsonResponse([round("2306", NOW - 36 * HOUR)])),
      on("GET", "cp_contest_standings", () => jsonResponse([{ contest_id: "2306", rows: [{ rank: 815, yours: true }] }])),
      on("GET", "cp_rating_changes", () =>
        jsonResponse([{ contest_id: "2306", rank: 812, old_rating: 1650, new_rating: 1695 }]),
      ),
      on("GET", "cp_submissions", () => jsonResponse([])),
    );

    const load = await loadPastRounds(supabase, NOW);

    expect(load.ok && load.rounds[0]).toMatchObject({
      standingsRank: 815,
      ratedRank: 812,
      rating: { old: 1650, new: 1695 },
    });
  });

  test("asks for nothing more when you have no past rounds", async () => {
    const { supabase, fake } = supabaseWith(on("GET", "cp_my_contests", () => jsonResponse([])));

    await expect(loadPastRounds(supabase, NOW)).resolves.toEqual({ ok: true, rounds: [] });
    expect(fake.calls).toHaveLength(1);
  });

  test("says why when a read fails, and logs it", async () => {
    const { supabase } = supabaseWith(
      on("GET", "cp_my_contests", () => jsonResponse([round("2306", NOW - 36 * HOUR)])),
      on("GET", "cp_contest_standings", refused("relation does not exist", 404, "42P01")),
      on("GET", "cp_rating_changes", () => jsonResponse([])),
      on("GET", "cp_submissions", () => jsonResponse([])),
    );

    await expect(loadPastRounds(supabase, NOW)).resolves.toEqual({
      ok: false,
      error: "Couldn't read your past rounds: relation does not exist",
    });
    expect(consoleError).toHaveBeenCalled();
  });

  test("says when the rows come back in a shape it can't use", async () => {
    const { supabase } = supabaseWith(
      on("GET", "cp_my_contests", () => jsonResponse([round("2306", NOW - 36 * HOUR, { submitted: "yes" })])),
    );

    await expect(loadPastRounds(supabase, NOW)).resolves.toMatchObject({ ok: false });
  });
});

describe("pickLastRound", () => {
  const past = (endAt: number): PastRound => ({
    contestId: "2306",
    name: "Hello 2027",
    kind: "CF",
    startAt: endAt - 2 * HOUR,
    endAt,
    phase: "FINISHED",
    submitted: true,
    standingsRank: 812,
    ratedRank: null,
    solved: 3,
    rating: null,
  });

  test("shows your newest round for 3 days after it ends", () => {
    expect(pickLastRound([past(NOW - HOUR)], NOW)?.contestId).toBe("2306");
    expect(pickLastRound([past(NOW - LAST_ROUND_SHOWN_MS + 1)], NOW)).not.toBeNull();
    expect(pickLastRound([past(NOW - LAST_ROUND_SHOWN_MS)], NOW)).toBeNull();
    expect(pickLastRound([], NOW)).toBeNull();
  });
});
