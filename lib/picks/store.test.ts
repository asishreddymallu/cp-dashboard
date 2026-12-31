import { describe, expect, it } from "vitest";
import { jsonResponse } from "@/test/fake-fetch";
import { createClient } from "@supabase/supabase-js";
import { fakeFetch } from "@/test/fake-fetch";
import { on, refused, sent, supabaseWith } from "@/test/supabase-fake";
import { createSupabasePicksStore, type Offer } from "./store";

const OFFER: Offer = { day: "2026-12-31", slot: 1, attempt: 1, problemId: "1985F", kind: "weak", tag: "dp", reason: "dp at 1500", state: "shown" };

function stores(...routes: Parameters<typeof supabaseWith>) {
  const reader = supabaseWith(...routes);
  const writer = supabaseWith(...routes);
  return { reader, writer, store: createSupabasePicksStore({ read: reader.supabase, write: writer.supabase }) };
}

describe("readOffers", () => {
  it("reads your offers from a day on, newest day first", async () => {
    const { reader, store } = stores(
      on("GET", "cp_daily_picks", () =>
        jsonResponse([{ day: "2026-12-31", slot: 1, attempt: 1, problem_id: "1985F", kind: "weak", tag: "dp", reason: "dp at 1500", state: "shown" }]),
      ),
    );

    await expect(store.readOffers("2026-12-17")).resolves.toEqual([OFFER]);
    const { params } = sent(reader.fake, 0);
    expect([params.get("platform"), params.get("day"), params.get("order")]).toEqual(["eq.cf", "gte.2026-12-17", "day.desc,slot.asc,attempt.asc"]);
  });

  it("says what it couldn't read", async () => {
    const { store } = stores(on("GET", "cp_daily_picks", refused("permission denied")));

    await expect(store.readOffers("2026-12-17")).rejects.toThrow("Supabase couldn't read your picks: permission denied");
  });

  it("rejects rows in a shape it can't use", async () => {
    const { store } = stores(on("GET", "cp_daily_picks", () => jsonResponse([{ day: "2026-12-31", state: "maybe" }])));

    await expect(store.readOffers("2026-12-17")).rejects.toThrow("Supabase returned your picks in an unexpected shape.");
  });
});

describe("insertOffers", () => {
  it("writes with the secret key, ignoring any whose slot and attempt are taken", async () => {
    const { writer, store } = stores(on("POST", "cp_daily_picks", () => jsonResponse([], 201)));

    await store.insertOffers([OFFER]);

    const request = sent(writer.fake, 0);
    expect(request.params.get("on_conflict")).toBe("platform,day,slot,attempt");
    expect(request.prefer).toContain("resolution=ignore-duplicates");
    expect(request.body).toEqual([
      { platform: "cf", day: "2026-12-31", slot: 1, attempt: 1, problem_id: "1985F", kind: "weak", tag: "dp", reason: "dp at 1500", state: "shown" },
    ]);
  });

  it("sends nothing for no offers, and says when the server can't write", async () => {
    const { writer, store } = stores();
    await store.insertOffers([]);
    expect(writer.fake.calls).toHaveLength(0);

    const readOnly = createSupabasePicksStore({ read: writer.supabase, write: null });
    await expect(readOnly.insertOffers([OFFER])).rejects.toThrow("SUPABASE_SECRET_KEY isn't set");
  });

  it("says why when the save fails", async () => {
    const { store } = stores(on("POST", "cp_daily_picks", refused("boom", 500, "XX000")));

    await expect(store.insertOffers([OFFER])).rejects.toThrow("Supabase couldn't save the picks: boom");
  });
});

describe("setState", () => {
  it("moves an offer out of the state it must be in, and says whether it did", async () => {
    const { writer, store } = stores(on("PATCH", "cp_daily_picks", () => jsonResponse([{ slot: 1 }])));

    await expect(store.setState(OFFER, "shown", "skipped")).resolves.toBe(true);

    const { params, body } = sent(writer.fake, 0);
    expect([params.get("day"), params.get("slot"), params.get("attempt"), params.get("state")]).toEqual(["eq.2026-12-31", "eq.1", "eq.1", "eq.shown"]);
    expect(body).toMatchObject({ state: "skipped" });
  });

  it("is false when nothing was in that state", async () => {
    const { store } = stores(on("PATCH", "cp_daily_picks", () => jsonResponse([])));

    await expect(store.setState(OFFER, "not_today", "shown")).resolves.toBe(false);
  });
});

describe("readCandidates", () => {
  const row = (index: number) => ({ problem_id: `${1000 + index}A`, name: `P${index}`, rating: 1600, tags: ["dp"], solved_count: index === 0 ? null : 5000 });

  it("asks cp_pick_candidates for a rating range, a solve floor and the recent-round rule", async () => {
    const { reader, store } = stores(on("POST", "rpc/cp_pick_candidates", () => jsonResponse([row(0), row(1)])));

    await expect(store.readCandidates([1400, 1800], 1000)).resolves.toEqual([
      { problemId: "1000A", name: "P0", rating: 1600, tags: ["dp"], solvedCount: 0 },
      { problemId: "1001A", name: "P1", rating: 1600, tags: ["dp"], solvedCount: 5000 },
    ]);
    expect(sent(reader.fake, 0).body).toEqual({ p_min: 1400, p_max: 1800, p_min_solved: 1000, p_recent_days: 30 });
  });

  it("reads on a page at a time while pages come back full, as a request returns at most 1,000", async () => {
    let call = 0;
    const { reader, store } = stores(
      on("POST", "rpc/cp_pick_candidates", () => {
        call += 1;
        return jsonResponse(Array.from({ length: call === 1 ? 1000 : 3 }, (_, index) => row(index + (call - 1) * 1000)));
      }),
    );

    const all = await store.readCandidates([1400, 1800], 1000);

    expect(all).toHaveLength(1003);
    expect(sent(reader.fake, 1).params.get("offset")).toBe("1000");
  });
});

describe("the other reads", () => {
  it("maps when you last practised each tag to epoch ms", async () => {
    const { store } = stores(on("GET", "cp_tag_practice", () => jsonResponse([{ tag: "dp", last_attempted_at: "2026-12-28T10:00:00+00:00" }])));

    await expect(store.readLastAttempts()).resolves.toEqual(new Map([["dp", Date.parse("2026-12-28T10:00:00Z")]]));
  });

  it("looks up only the ids it's given, and nothing for none", async () => {
    const { reader, store } = stores(
      on("GET", "cp_problems", () => jsonResponse([{ problem_id: "1985F", name: "Final Boss", rating: 1500, tags: ["dp"] }])),
      on("GET", "cp_solved_problems", () => jsonResponse([{ problem_id: "1985F" }])),
    );

    await expect(store.readProblems(["1985F"])).resolves.toEqual(new Map([["1985F", { name: "Final Boss", rating: 1500, tags: ["dp"] }]]));
    await expect(store.readSolved(["1985F", "4A"])).resolves.toEqual(new Set(["1985F"]));
    expect(sent(reader.fake, 1).params.get("problem_id")).toBe("in.(1985F,4A)");
    await expect(store.readProblems([])).resolves.toEqual(new Map());
    await expect(store.readSolved([])).resolves.toEqual(new Set());
    expect(reader.fake.calls).toHaveLength(2);
  });

  it("reads the tag stats in pages too", async () => {
    const { store } = stores(on("GET", "cp_tag_rating_stats", () => jsonResponse([{ tag: "dp", rating: 1500, attempted: 5, solved: 3, wrong_before_solve: 4 }])));

    await expect(store.readTagStats()).resolves.toEqual([{ tag: "dp", rating: 1500, attempted: 5, solved: 3, wrong_before_solve: 4 }]);
  });
});

describe("readRating", () => {
  it("is your rating, or null while you're unrated", async () => {
    const rated = stores(on("GET", "cp_rating_changes", () => jsonResponse([{ new_rating: 1470 }])));
    const unrated = stores(on("GET", "cp_rating_changes", () => jsonResponse([])));

    await expect(rated.store.readRating()).resolves.toBe(1470);
    await expect(unrated.store.readRating()).resolves.toBeNull();
  });

  it("fails, rather than reading as unrated, when it can't be read", async () => {
    const { store } = stores(on("GET", "cp_rating_changes", refused("timeout", 500, "XX000")));

    await expect(store.readRating()).rejects.toThrow("Supabase couldn't read your rating: timeout");
  });
});

describe("reading the picks again after a write, in one server render", () => {
  /**
   * A client whose fetch memoizes as Next.js does while it renders a Server
   * Component: a GET with the same URL and no AbortSignal gets the first
   * answer again.
   */
  function renderingStore() {
    let stored: unknown[] = [];
    const fake = fakeFetch(
      on("GET", "cp_daily_picks", () => jsonResponse(stored)),
      on("POST", "cp_daily_picks", () => {
        stored = [{ day: "2026-12-31", slot: 1, attempt: 1, problem_id: "1985F", kind: "weak", tag: "dp", reason: "dp at 1500", state: "shown" }];
        return jsonResponse([], 201);
      }),
    );
    const memo = new Map<string, Response>();
    const memoizing = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const memoized = (init?.method ?? "GET") === "GET" && !init?.signal;
      if (memoized && memo.has(url)) return memo.get(url)!.clone();
      const response = await fake(url, init);
      if (memoized) memo.set(url, response.clone());
      return response;
    };
    const client = createClient("https://abc.supabase.co", "sb_secret_test", {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: memoizing },
    });
    return createSupabasePicksStore({ read: client, write: client });
  }

  it("sees the picks it just stored, though the first read found none", async () => {
    const store = renderingStore();

    await expect(store.readOffers("2026-12-17")).resolves.toEqual([]);
    await store.insertOffers([OFFER]);

    await expect(store.readOffers("2026-12-17")).resolves.toEqual([OFFER]);
  });
});
