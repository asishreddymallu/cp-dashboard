import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from "vitest";
import { jsonResponse, textResponse } from "@/test/fake-fetch";
import { on, refused, sent, supabaseWith, type Route } from "@/test/supabase-fake";
import { loadTodayStats } from "./load";

// Friday 25 December 2026, 16:00 in India.
const NOW = Date.parse("2026-12-25T10:30:00.000Z");

const SYNCED = "2026-12-25T10:20:00+00:00";

/** `total` rows of cp_solved_problems, as the week's read gets them. */
const solvedRows = (total: number) => () =>
  jsonResponse(Array.from({ length: total }, (_, n) => ({ problem_id: `${2300 + n}A` })));

interface Replies {
  rating?: () => Response;
  days?: () => Response;
  solved?: () => Response;
  account?: () => Response;
  states?: () => Response;
}

/** The five reads, each answered by `replies` or with an empty table. */
function routes(replies: Replies = {}): Route[] {
  const empty = () => jsonResponse([]);
  return [
    on("GET", "cp_rating_changes", replies.rating ?? empty),
    on("GET", "cp_accepted_days", replies.days ?? empty),
    on("GET", "cp_solved_problems", replies.solved ?? empty),
    on("GET", "cp_accounts", replies.account ?? (() => jsonResponse([{ last_synced_at: null }]))),
    on("GET", "cp_sync_state", replies.states ?? empty),
  ];
}

function state(resource: string, lastError: string | null = null) {
  return { resource, last_success_at: SYNCED, last_error: lastError };
}

let consoleError: MockInstance<typeof console.error>;

beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

describe("loadTodayStats", () => {
  test("puts together the rating, streak, week's solves and sync state", async () => {
    const { supabase } = supabaseWith(
      ...routes({
        rating: () => jsonResponse([{ old_rating: 1579, new_rating: 1493 }]),
        days: () => jsonResponse([{ day: "2026-12-25" }, { day: "2026-12-24" }, { day: "2026-12-22" }]),
        solved: solvedRows(14),
        account: () => jsonResponse([{ last_synced_at: SYNCED }]),
        states: () =>
          jsonResponse([
            state("contests", "Codeforces contest.list: Internal error"),
            state("rating"),
            state("submissions"),
            state("problemset"),
          ]),
      }),
    );

    await expect(loadTodayStats(supabase, NOW)).resolves.toEqual({
      ok: true,
      stats: {
        rating: { value: 1493, change: -86 },
        streakDays: 2,
        solvedThisWeek: 14,
        lastSyncedAt: SYNCED,
        synced: { rating: true, submissions: true },
        failures: [{ resource: "contests", error: "Codeforces contest.list: Internal error" }],
      },
    });
  });

  test("asks only for what it needs, with the platform and the week in IST", async () => {
    const { supabase, fake } = supabaseWith(...routes());

    await loadTodayStats(supabase, NOW);

    const byTable = new Map(fake.calls.map((_, index) => [sent(fake, index).table, sent(fake, index)]));
    for (const request of byTable.values()) expect(request.params.get("platform")).toBe("eq.cf");

    const rating = byTable.get("cp_rating_changes");
    expect(rating?.params.get("order")).toBe("rated_at.desc");
    expect(rating?.params.get("limit")).toBe("1");

    const days = byTable.get("cp_accepted_days");
    expect(days?.params.get("order")).toBe("day.desc");

    // Rows, not a HEAD count: a HEAD reply has no body, so its errors lose their reason.
    const solved = byTable.get("cp_solved_problems");
    expect(solved?.method).toBe("GET");
    expect(solved?.params.get("select")).toBe("problem_id");
    // Monday 21 December, 00:00 in India.
    expect(solved?.params.get("first_solved_at")).toBe("gte.2026-12-20T18:30:00.000Z");
  });

  test("before the first sync: nothing to show, and nothing has synced", async () => {
    const { supabase } = supabaseWith(...routes());

    await expect(loadTodayStats(supabase, NOW)).resolves.toEqual({
      ok: true,
      stats: {
        rating: null,
        streakDays: 0,
        solvedThisWeek: 0,
        lastSyncedAt: null,
        synced: { rating: false, submissions: false },
        failures: [],
      },
    });
  });

  test("tells an unrated account from one whose rating hasn't synced", async () => {
    const { supabase } = supabaseWith(
      ...routes({ states: () => jsonResponse([state("rating"), state("submissions")]) }),
    );

    const load = await loadTodayStats(supabase, NOW);

    expect(load).toMatchObject({ ok: true, stats: { rating: null, synced: { rating: true } } });
  });

  test("lists failures in sync order and leaves out resources it doesn't know", async () => {
    const { supabase } = supabaseWith(
      ...routes({
        states: () =>
          jsonResponse([
            state("problemset", "Codeforces problemset.problems: no reply within 15 s"),
            state("blogs", "not ours"),
            state("submissions", "Supabase couldn't save submissions: timeout"),
          ]),
      }),
    );

    const load = await loadTodayStats(supabase, NOW);

    expect(load).toMatchObject({
      stats: {
        failures: [
          { resource: "submissions", error: "Supabase couldn't save submissions: timeout" },
          { resource: "problemset", error: "Codeforces problemset.problems: no reply within 15 s" },
        ],
      },
    });
  });

  test("says what failed, and logs it, when a read is refused", async () => {
    const message = "Could not find the table 'public.cp_accepted_days' in the schema cache";
    const { supabase } = supabaseWith(...routes({ days: refused(message, 404, "PGRST205") }));

    await expect(loadTodayStats(supabase, NOW)).resolves.toEqual({
      ok: false,
      error: `Couldn't read the Codeforces stats: ${message}`,
    });
    expect(consoleError).toHaveBeenCalledWith("[today] reading the Codeforces stats failed:", message);
  });

  test("says why the week's solves couldn't be read, instead of counting none", async () => {
    const message = "Could not find the table 'public.cp_solved_problems' in the schema cache";
    const { supabase } = supabaseWith(...routes({ solved: refused(message, 404, "PGRST205") }));

    await expect(loadTodayStats(supabase, NOW)).resolves.toEqual({
      ok: false,
      error: `Couldn't read the Codeforces stats: ${message}`,
    });
  });

  test("names the HTTP status when a gateway's error page answers instead of Supabase", async () => {
    const page = "<!DOCTYPE html><html><body><h1>502 Bad Gateway</h1></body></html>";
    const { supabase } = supabaseWith(
      ...routes({ states: () => textResponse(page, 502, { "content-type": "text/html" }) }),
    );

    await expect(loadTodayStats(supabase, NOW)).resolves.toEqual({
      ok: false,
      error: "Couldn't read the Codeforces stats: HTTP 502, not a Supabase reply",
    });
  });

  test("refuses rows in an unexpected shape", async () => {
    const { supabase } = supabaseWith(
      ...routes({ rating: () => jsonResponse([{ old_rating: 1579, new_rating: "1493" }]) }),
    );

    await expect(loadTodayStats(supabase, NOW)).resolves.toEqual({
      ok: false,
      error: "Couldn't read the Codeforces stats: Supabase returned them in an unexpected shape.",
    });
  });
});
