import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TagRatingRow } from "@/lib/analytics/tag-grid";
import { MemoryPicksStore } from "@/test/memory-picks-store";
import { hidePickToday, restorePick, skipPick, type ChangeDeps } from "./change";
import type { PickCandidate } from "./choose";
import { currentOffers, loadTodaysPicks } from "./service";

const NOW = Date.parse("2026-12-31T09:45:00.000Z");
const DAY = "2026-12-31";
const cell = (tag: string, rating: number, attempted: number, solved: number, wrong = 0): TagRatingRow => ({ tag, rating, attempted, solved, wrong_before_solve: wrong });
const problems = (tag: string, level: number, count: number): PickCandidate[] =>
  Array.from({ length: count }, (_, index) => ({ problemId: `${tag}-${level}-${index}`, name: `${tag} ${level} #${index}`, rating: level, tags: [tag], solvedCount: (index + 1) * 2000 }));

let store: MemoryPicksStore;
let owner: boolean;

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  owner = true;
  store = new MemoryPicksStore();
  store.stats = [cell("graphs", 1500, 3, 1), cell("math", 1500, 4, 1, 1), cell("dp", 1500, 5, 3, 4), cell("greedy", 1500, 8, 7, 3)];
  store.lastAttempts = new Map([["graphs", NOW - 40 * 86_400_000], ["math", NOW - 10 * 86_400_000], ["dp", NOW - 3 * 86_400_000]]);
  store.candidates = ["graphs", "math", "dp", "greedy", "strings"].flatMap((tag) => [...problems(tag, 1500, 6), ...problems(tag, 1600, 6), ...problems(tag, 1700, 6)]);
});
afterEach(() => vi.restoreAllMocks());

const deps = (): ChangeDeps => ({ store, now: () => NOW, isOwner: async () => owner });
const today = async () => {
  const load = await loadTodaysPicks(deps());
  if (!load.ok) throw new Error(load.error);
  return load.data.picks;
};

describe("skipPick", () => {
  it("swaps the pick for another in the same slot: attempt 2 shows, attempt 1 is skipped", async () => {
    const before = await today();

    await expect(skipPick({ slot: 2 }, deps())).resolves.toEqual({ ok: true });

    const after = await today();
    expect(after).toHaveLength(4);
    expect(after[1]).toMatchObject({ slot: 2, kind: "weak", attempt: 2 });
    expect(after[1]?.problemId).not.toBe(before[1]?.problemId);
    expect(store.offers.find((offer) => offer.slot === 2 && offer.attempt === 1)?.state).toBe("skipped");
    expect(after.map((pick) => pick.problemId).filter((_, index) => index !== 1)).toEqual(before.map((pick) => pick.problemId).filter((_, index) => index !== 1));
  });

  it("keeps the four picks on four different tags", async () => {
    await today();
    await skipPick({ slot: 1 }, deps());
    await skipPick({ slot: 4 }, deps());

    const tags = (await today()).map((pick) => pick.tag);
    expect(new Set(tags).size).toBe(4);
  });

  it("never brings back a problem offered today", async () => {
    await today();
    for (let round = 0; round < 3; round += 1) await skipPick({ slot: 3 }, deps());

    const offered = store.offers.filter((offer) => offer.day === DAY).map((offer) => offer.problemId);
    expect(new Set(offered).size).toBe(offered.length);
  });

  it("leaves the pick alone, and says so, when nothing else fits", async () => {
    const before = await today();
    store.candidates = store.candidates.filter((candidate) => before.some((pick) => pick.problemId === candidate.problemId));

    const result = await skipPick({ slot: 1 }, deps());

    expect(result).toEqual({ ok: false, error: "No other problem fits this pick today." });
    expect(currentOffers(store.offers, DAY).get(1)?.state).toBe("shown");
    expect(store.offers.filter((offer) => offer.slot === 1)).toHaveLength(1);
  });

  it("loses gracefully when another tab skipped the same pick first", async () => {
    await today();
    store.beforeInsert = () => {
      store.beforeInsert = null;
      store.offers.push({ day: DAY, slot: 2, attempt: 2, problemId: "other-tab", kind: "weak", tag: "x", reason: "x", state: "shown" });
    };

    await expect(skipPick({ slot: 2 }, deps())).resolves.toEqual({ ok: false, error: "That pick had already changed." });
    expect(currentOffers(store.offers, DAY).get(2)?.problemId).toBe("other-tab");
  });

  it("won't skip a pick hidden for today", async () => {
    await today();
    await hidePickToday({ slot: 1 }, deps());

    await expect(skipPick({ slot: 1 }, deps())).resolves.toEqual({
      ok: false,
      error: "That pick is hidden for today: put it back first.",
    });
  });
});

describe("hidePickToday and restorePick", () => {
  it("hides a pick for today with no replacement, and puts it back", async () => {
    const before = await today();

    await expect(hidePickToday({ slot: 3 }, deps())).resolves.toEqual({ ok: true });
    const hidden = await today();
    expect(hidden).toHaveLength(4);
    expect(hidden[2]).toMatchObject({ slot: 3, state: "not_today", problemId: before[2]?.problemId });

    await expect(restorePick({ slot: 3 }, deps())).resolves.toEqual({ ok: true });
    expect((await today())[2]?.state).toBe("shown");
  });

  it("says when the pick had already changed", async () => {
    await today();
    await hidePickToday({ slot: 1 }, deps());

    await expect(hidePickToday({ slot: 1 }, deps())).resolves.toEqual({ ok: false, error: "That pick had already changed." });
    await expect(restorePick({ slot: 2 }, deps())).resolves.toEqual({ ok: false, error: "That pick had already changed." });
  });
});

describe("who and what", () => {
  it.each([
    ["skip", skipPick],
    ["hide", hidePickToday],
    ["restore", restorePick],
  ])("refuses everyone but the owner to %s", async (_, action) => {
    await today();
    owner = false;

    await expect(action({ slot: 1 }, deps())).resolves.toEqual({ ok: false, error: "You're signed out. Sign in again to change today's picks." });
    expect(store.offers.every((offer) => offer.state === "shown")).toBe(true);
  });

  it.each([{ slot: 0 }, { slot: 5 }, { slot: "1" }, { slot: 1.5 }, {}, null])("refuses %j as a slot", async (input) => {
    await expect(skipPick(input, deps())).resolves.toEqual({ ok: false, error: "That isn't one of today's picks." });
  });

  it("says when there's no pick in that slot today", async () => {
    await expect(skipPick({ slot: 2 }, deps())).resolves.toEqual({ ok: false, error: "That pick isn't there any more." });
  });

  it("says why, and logs it, when the database fails", async () => {
    await today();
    store.failing.add("setState");

    const result = await hidePickToday({ slot: 1 }, deps());

    expect(result).toEqual({ ok: false, error: "Couldn't hide that pick: Supabase couldn't setState: connection reset" });
    expect(console.error).toHaveBeenCalled();
  });
});
