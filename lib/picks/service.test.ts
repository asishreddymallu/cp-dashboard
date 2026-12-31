import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TagRatingRow } from "@/lib/analytics/tag-grid";
import { MemoryPicksStore } from "@/test/memory-picks-store";
import type { PickCandidate } from "./choose";
import { currentOffers, dayBefore, loadTodaysPicks, standInRating } from "./service";

// 15:15 IST on Thu 31 Dec 2026.
const NOW = Date.parse("2026-12-31T09:45:00.000Z");
const DAY = "2026-12-31";
const AGO = (days: number) => NOW - days * 86_400_000;

const cell = (tag: string, rating: number, attempted: number, solved: number, wrong = 0): TagRatingRow => ({
  tag,
  rating,
  attempted,
  solved,
  wrong_before_solve: wrong,
});

function problems(tag: string, level: number, count: number): PickCandidate[] {
  return Array.from({ length: count }, (_, index) => ({
    problemId: `${tag}-${level}-${index}`,
    name: `${tag} ${level} #${index}`,
    rating: level,
    tags: [tag],
    solvedCount: (index + 1) * 2000,
  }));
}

let store: MemoryPicksStore;

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  store = new MemoryPicksStore();
  store.stats = [
    cell("graphs", 1500, 3, 1),
    cell("math", 1500, 4, 1, 1),
    cell("dp", 1500, 5, 3, 4),
    cell("greedy", 1500, 8, 7, 3),
  ];
  store.lastAttempts = new Map([["graphs", AGO(40)], ["math", AGO(10)], ["dp", AGO(3)], ["greedy", AGO(2)]]);
  store.candidates = ["graphs", "math", "dp", "greedy", "strings"].flatMap((tag) => [
    ...problems(tag, 1500, 6),
    ...problems(tag, 1600, 6),
    ...problems(tag, 1700, 6),
  ]);
  for (const candidate of store.candidates) {
    store.problems.set(candidate.problemId, { name: candidate.name, rating: candidate.rating, tags: [...candidate.tags] });
  }
});

afterEach(() => vi.restoreAllMocks());

const deps = (now = NOW) => ({ store, now: () => now });

describe("loadTodaysPicks", () => {
  it("makes four picks the first time on a day, three weak and one stretch, and stores them", async () => {
    const load = await loadTodaysPicks(deps());

    expect(load.ok && load.data.day).toBe(DAY);
    const picks = load.ok ? load.data.picks : [];
    expect(picks.map((pick) => [pick.slot, pick.kind])).toEqual([[1, "weak"], [2, "weak"], [3, "weak"], [4, "stretch"]]);
    expect(store.offers).toHaveLength(4);
    expect(store.offers.every((offer) => offer.day === DAY && offer.attempt === 1 && offer.state === "shown")).toBe(true);
    expect(picks[0]).toMatchObject({ name: expect.stringContaining("#"), rating: expect.any(Number), done: false, state: "shown" });
  });

  it("keeps them for the rest of the day, however your stats move", async () => {
    const first = await loadTodaysPicks(deps());
    store.stats = [cell("strings", 1500, 9, 0, 9)];
    store.calls.clear();
    const second = await loadTodaysPicks(deps(NOW + 5 * 3_600_000));

    expect(second).toEqual(first);
    expect(store.calls.get("readCandidates")).toBeUndefined();
    expect(store.offers).toHaveLength(4);
  });

  it("makes new ones for the next India-time day, which starts at 18:30 UTC", async () => {
    await loadTodaysPicks(deps(Date.parse("2026-12-31T18:29:00.000Z")));
    expect(store.offers.every((offer) => offer.day === "2026-12-31")).toBe(true);

    const next = await loadTodaysPicks(deps(Date.parse("2026-12-31T18:31:00.000Z")));

    expect(next.ok && next.data.day).toBe("2027-01-01");
    expect(store.offers).toHaveLength(8);
  });

  it("marks a pick done when you've solved it", async () => {
    const first = await loadTodaysPicks(deps());
    const solved = first.ok ? first.data.picks[1]!.problemId : "";
    store.solved.add(solved);

    const again = await loadTodaysPicks(deps());

    expect(again.ok && again.data.picks.map((pick) => pick.done)).toEqual([false, true, false, false]);
  });

  it("uses the other request's picks when two ask for the same new day at once", async () => {
    // Another request stores its picks between this one reading the day and writing its own.
    let rival: MemoryPicksStore["offers"] = [];
    store.beforeInsert = () => {
      if (rival.length === 0) {
        rival = [{ day: DAY, slot: 1, attempt: 1, problemId: "dp-1500-5", kind: "weak", tag: "dp", reason: "rival", state: "shown" }];
        store.offers.push(...rival);
      }
    };

    const load = await loadTodaysPicks(deps());

    expect(load.ok && load.data.picks[0]).toMatchObject({ problemId: "dp-1500-5", reason: "rival" });
    expect(store.offers.filter((offer) => offer.slot === 1)).toHaveLength(1);
  });

  it("goes a little easier on yesterday's tags, and doesn't offer a problem from the last week again", async () => {
    const yesterday = await loadTodaysPicks(deps(NOW - 86_400_000));
    const offeredYesterday = yesterday.ok ? yesterday.data.picks.map((pick) => pick.problemId) : [];

    const today = await loadTodaysPicks(deps());

    expect(today.ok && today.data.picks.map((pick) => pick.problemId).some((id) => offeredYesterday.includes(id))).toBe(false);
  });

  it("doesn't offer a problem you skipped, for 2 weeks", async () => {
    store.offers.push({ day: dayBefore(DAY, 10), slot: 1, attempt: 1, problemId: "graphs-1500-5", kind: "weak", tag: "graphs", reason: "x", state: "skipped" });
    store.offers.push({ day: dayBefore(DAY, 10), slot: 1, attempt: 2, problemId: "graphs-1600-5", kind: "weak", tag: "graphs", reason: "x", state: "skipped" });

    const load = await loadTodaysPicks(deps());

    const ids = load.ok ? load.data.picks.map((pick) => pick.problemId) : [];
    expect(ids).not.toContain("graphs-1500-5");
    expect(ids).not.toContain("graphs-1600-5");
  });

  describe("with the choice narrowed to one problem per slot", () => {
    beforeEach(() => {
      store.candidates = [...problems("graphs", 1500, 1), ...problems("math", 1500, 1), ...problems("dp", 1500, 1), ...problems("strings", 1700, 1)];
    });
    const yesterdaysOffer = (state: "shown" | "skipped" | "not_today") => ({
      day: dayBefore(DAY, 1), slot: 1, attempt: 1, problemId: "dp-1500-0", kind: "weak" as const, tag: "dp", reason: "x", state,
    });

    it("offers a problem you hid with Not today again the next day", async () => {
      store.offers.push(yesterdaysOffer("not_today"));

      const load = await loadTodaysPicks(deps());

      expect(load.ok && load.data.picks.map((pick) => pick.problemId)).toContain("dp-1500-0");
    });

    it("still keeps a problem you were shown yesterday, and one you skipped, out of today's", async () => {
      for (const state of ["shown", "skipped"] as const) {
        store.offers.length = 0;
        store.offers.push(yesterdaysOffer(state));

        const load = await loadTodaysPicks(deps());

        expect(load.ok && load.data.picks.map((pick) => pick.problemId)).not.toContain("dp-1500-0");
      }
    });
  });

  it("makes nothing, and says why, when your rating can't be read", async () => {
    store.failing.add("readRating");

    const load = await loadTodaysPicks(deps());

    expect(load).toEqual({ ok: false, error: "Couldn't read today's picks: Supabase couldn't readRating: connection reset" });
    expect(store.offers).toHaveLength(0);
  });

  it("makes do with a lower solve-count floor when too few problems pass the first", async () => {
    store.candidates = store.candidates.map((candidate) => ({ ...candidate, solvedCount: 500 }));

    const load = await loadTodaysPicks(deps());

    expect(load.ok && load.data.picks).toHaveLength(4);
    expect(store.calls.get("readCandidates")).toBe(2);
  });

  it("bands an unrated account by where its solves are", async () => {
    store.rating = null;
    store.stats = [cell("dp", 800, 10, 10), cell("math", 1200, 10, 10), cell("greedy", 1400, 4, 4)];
    store.candidates = ["dp", "math", "greedy", "strings"].flatMap((tag) => [...problems(tag, 1400, 8), ...problems(tag, 1500, 8), ...problems(tag, 1600, 8), ...problems(tag, 1700, 8)]);

    const load = await loadTodaysPicks(deps());

    expect(load.ok && load.data.picks.length).toBeGreaterThan(0);
  });

  it("has no picks, rather than odd ones, when nothing fits", async () => {
    store.candidates = [];

    const load = await loadTodaysPicks(deps());

    expect(load).toEqual({ ok: true, data: { day: DAY, picks: [] } });
  });

  it("stores nothing for a day when nothing fits, so the next load tries again", async () => {
    const candidates = store.candidates;
    store.candidates = [];
    await loadTodaysPicks(deps());
    expect(store.offers).toHaveLength(0);

    store.candidates = candidates;
    const later = await loadTodaysPicks(deps(NOW + 60_000));

    expect(later.ok && later.data.picks).toHaveLength(4);
  });

  it("says why, and logs it, when the database fails", async () => {
    store.failing.add("readTagStats");

    const load = await loadTodaysPicks(deps());

    expect(load).toEqual({ ok: false, error: "Couldn't read today's picks: Supabase couldn't readTagStats: connection reset" });
    expect(console.error).toHaveBeenCalled();
  });
});

describe("standInRating", () => {
  it("is the 75th-percentile level of what you've solved, or 800 with nothing", () => {
    expect(standInRating([])).toBe(800);
    expect(standInRating([cell("dp", 900, 3, 0)])).toBe(800);
    expect(standInRating([cell("dp", 800, 8, 4), cell("math", 1200, 4, 4)])).toBe(1200);
  });
});

describe("helpers", () => {
  it("counts days back across a month and a year", () => {
    expect(dayBefore("2027-01-01", 1)).toBe("2026-12-31");
    expect(dayBefore("2026-12-31", 14)).toBe("2026-12-17");
    expect(dayBefore("2026-03-01", 1)).toBe("2026-02-28");
  });

  it("takes each slot's latest attempt on the day", () => {
    const offer = (slot: number, attempt: number, day = DAY) => ({
      day, slot, attempt, problemId: `p${slot}${attempt}`, kind: "weak" as const, tag: "dp", reason: "x", state: "shown" as const,
    });
    const current = currentOffers([offer(1, 1), offer(1, 2), offer(2, 1), offer(1, 3, "2026-12-30")], DAY);

    expect([...current.values()].map((o) => o.problemId).sort()).toEqual(["p12", "p21"]);
  });
});
