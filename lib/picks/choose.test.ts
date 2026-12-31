import { describe, expect, it } from "vitest";
import type { TagRatingRow } from "@/lib/analytics/tag-grid";
import {
  candidateRange,
  choosePicks,
  hashUnit,
  problemScore,
  SLOTS,
  stretchLevels,
  weakLevels,
  type ChooseInput,
  type PickCandidate,
} from "./choose";

const NOW = Date.parse("2026-12-31T08:00:00.000Z");
const DAY = 86_400_000;
const ago = (days: number) => NOW - days * DAY;

const cell = (tag: string, rating: number, attempted: number, solved: number, wrong = 0): TagRatingRow => ({
  tag,
  rating,
  attempted,
  solved,
  wrong_before_solve: wrong,
});

/** Problems for a tag at a level: `count` of them, the n-th with n×1000 solves behind it. */
function problems(tag: string, level: number, count: number, extraTags: string[] = []): PickCandidate[] {
  return Array.from({ length: count }, (_, index) => ({
    problemId: `${tag.replace(/\W/g, "")}-${level}-${index}`,
    name: `${tag} ${level} #${index}`,
    rating: level,
    tags: [tag, ...extraTags],
    solvedCount: (index + 1) * 1000,
  }));
}

/*
 * A rating of 1470: weak picks at 1500 and 1600, the stretch pick at 1600 and
 * 1700, evidence pooled over 1200 to 1770.
 *   graphs: 1 of 3 solved at 1500, never tried since 40 days ago
 *   math:   1 of 4 at 1500: the weakest cell
 *   dp:     2 of 6 at 1400 and 3 of 5 at 1500, many wrong attempts
 *   greedy: solves nearly everything
 * and no history on strings; trees were last tried 25 days ago.
 */
const BASE: ChooseInput = {
  rating: 1470,
  day: "2026-12-31",
  now: NOW,
  stats: [
    cell("graphs", 1500, 3, 1, 0),
    cell("math", 1500, 4, 1, 1),
    cell("dp", 1400, 6, 2, 6),
    cell("dp", 1500, 5, 3, 4),
    cell("greedy", 1400, 10, 9, 2),
    cell("greedy", 1500, 8, 7, 3),
    cell("trees", 1600, 2, 2, 0),
  ],
  lastAttempt: new Map([
    ["graphs", ago(40)],
    ["math", ago(10)],
    ["dp", ago(3)],
    ["greedy", ago(2)],
    ["trees", ago(25)],
  ]),
  candidates: [
    ...["graphs", "math", "dp", "greedy"].flatMap((tag) => [...problems(tag, 1500, 6), ...problems(tag, 1600, 6)]),
    ...problems("graphs", 1700, 6),
    ...problems("strings", 1600, 6),
    ...problems("strings", 1700, 6),
    ...problems("trees", 1600, 6),
    ...problems("trees", 1700, 6),
  ],
  recentTags: new Set(),
  avoidTags: new Set(),
  avoidProblems: new Set(),
};

const choose = (overrides: Partial<ChooseInput> = {}, requests = SLOTS) => choosePicks({ ...BASE, ...overrides }, requests);

describe("the rating bands", () => {
  it("puts weak picks from your rating rounded up to 100, to 100 above, and the stretch pick 200 to 300 above its hundred", () => {
    expect(weakLevels(1470)).toEqual([1500, 1600]);
    expect(stretchLevels(1470)).toEqual([1600, 1700]);
    expect(weakLevels(1500)).toEqual([1500, 1600]);
    expect(stretchLevels(1500)).toEqual([1700, 1800]);
    expect(weakLevels(1401)).toEqual([1500, 1600]);
  });

  it("stays within the ratings problems have", () => {
    expect(weakLevels(300)).toEqual([800, 800]);
    expect(stretchLevels(300)).toEqual([800, 800]);
    expect(weakLevels(3450)).toEqual([3500, 3500]);
    expect(stretchLevels(3450)).toEqual([3500, 3500]);
  });

  it("asks the database for both bands and a level around them", () => {
    expect(candidateRange(1470)).toEqual([1400, 1800]);
  });
});

describe("choosePicks", () => {
  it("picks three weak tags at the weak levels and a stretch tag at the stretch levels, all different tags", () => {
    const picks = choose();

    expect(picks.map((pick) => [pick.slot, pick.kind])).toEqual([[1, "weak"], [2, "weak"], [3, "weak"], [4, "stretch"]]);
    expect(new Set(picks.map((pick) => pick.tag)).size).toBe(4);
    for (const pick of picks.slice(0, 3)) expect(pick.problemId).toMatch(/-(1500|1600)-/);
    expect(picks[3]?.problemId).toMatch(/-(1600|1700)-/);
  });

  it("takes the tags you're weakest in, and not the one you solve nearly everything in", () => {
    const tags = choose().slice(0, 3).map((pick) => pick.tag);

    expect(tags).toEqual(["graphs", "math", "dp"]);
    expect(tags).not.toContain("greedy");
  });

  it("says why, from the strongest signal for the tag, with your own numbers", () => {
    const [graphs, math, dp] = choose();

    expect(graphs?.reason).toMatch(/^graphs at 1[56]00: (a weak cell \(1 of 3 solved\)|you solved 1 of 3 near this level)/);
    expect(math?.reason).toMatch(/^math at 1500: your weakest cell \(1 of 4 solved\)$/);
    expect(dp?.reason).toMatch(/^dp at 1[56]00: /);
  });

  it("says how many wrong attempts a solve takes when that is what stands out", () => {
    const stats = [cell("graphs", 1500, 5, 5, 25), cell("math", 1500, 5, 5, 0), cell("dp", 1500, 5, 5, 0), cell("greedy", 1500, 5, 5, 0)];
    const picks = choose({ stats, lastAttempt: new Map([["graphs", ago(1)], ["math", ago(1)], ["dp", ago(1)], ["greedy", ago(1)]]) });

    expect(picks[0]?.tag).toBe("graphs");
    // At 1500 you solve everything; at 1600 you've no history, so that is the level to try.
    expect(picks[0]?.reason).toBe("graphs at 1600: 5.0 wrong attempts per solve on average");
  });

  it("says how long it's been when that is what stands out", () => {
    const stats = [cell("graphs", 1500, 5, 5, 0), cell("math", 1500, 5, 5, 0), cell("dp", 1500, 5, 5, 0)];
    const picks = choose({ stats, lastAttempt: new Map([["graphs", ago(45)], ["math", ago(1)], ["dp", ago(1)]]) });

    expect(picks[0]).toMatchObject({ tag: "graphs" });
    expect(picks[0]?.reason).toBe("graphs at 1600: not practised in 45 days");
  });

  it("makes the stretch pick on the tag you've practised least lately, a never-tried one counting as 60 days", () => {
    const stretch = choose()[3];

    expect(stretch?.tag).toBe("strings");
    expect(stretch?.reason).toMatch(/^strings at 1[67]00: you haven't practised it yet$/);
  });

  it("takes a tag you tried 25 days ago over one tried yesterday, and says how long", () => {
    const picks = choose({ candidates: BASE.candidates.filter((candidate) => !candidate.tags.includes("strings")) });

    expect(picks[3]?.tag).toBe("trees");
    expect(picks[3]?.reason).toMatch(/^trees at 1[67]00: not practised in 25 days$/);
  });

  it("doesn't call a stretch pick \"practised today\" when the tag was: it says what that means for the pick", () => {
    const candidates = problems("dp", 1700, 6);
    const picks = choose({ stats: [], candidates, lastAttempt: new Map([["dp", NOW]]) }, [{ slot: 4, kind: "stretch" }]);

    expect(picks[0]?.reason).toBe("dp at 1700: a stretch, though you practised it today too");
  });

  it("prefers the tag with more problems when staleness ties, and skips a tag with too few for a stretch", () => {
    const stats: TagRatingRow[] = [];
    const candidates = [...problems("a-rare", 1700, 2), ...problems("zzz-common", 1700, 9), ...problems("m-mid", 1700, 6), ...BASE.candidates.filter((c) => c.tags[0] === "dp")];
    const picks = choose({ stats, candidates, lastAttempt: new Map() }, [{ slot: 4, kind: "stretch" }]);

    expect(picks[0]?.tag).toBe("zzz-common");
  });

  it("never offers what you've avoided, or a tag the other picks use", () => {
    const first = choose();
    const withoutThose = choose({ avoidProblems: new Set(first.map((pick) => pick.problemId)) });

    expect(withoutThose.map((pick) => pick.problemId)).not.toEqual(expect.arrayContaining(first.map((pick) => pick.problemId)));
    for (const pick of withoutThose) expect(first.map((p) => p.problemId)).not.toContain(pick.problemId);
    const swap = choose({ avoidTags: new Set(["graphs", "math"]) }, [{ slot: 2, kind: "weak" }]);
    expect(swap[0]?.tag).toBe("dp");
  });

  it("gives the same picks for the same day and may differ on another", () => {
    expect(choose()).toEqual(choose());
    const other = choose({ day: "2027-01-01" });
    expect(other.map((pick) => pick.tag)).toEqual(choose().map((pick) => pick.tag));
  });

  it("chooses, at its level, the problem with the best day-seeded score: half chance, half how many people solved it", () => {
    const [graphs] = choose();
    const level = Number(/-(\d+)-/.exec(graphs?.problemId ?? "")?.[1]);
    const options = BASE.candidates.filter((candidate) => candidate.tags.includes("graphs") && candidate.rating === level);
    const best = options.reduce((a, b) => (problemScore(BASE.day, b) > problemScore(BASE.day, a) ? b : a));

    expect(options.length).toBeGreaterThan(1);
    expect(graphs?.problemId).toBe(best.problemId);
  });

  it("scores a well-solved problem higher than a barely solved one, all else equal", () => {
    const popular = { problemId: "same", name: "a", rating: 1500, tags: ["dp"], solvedCount: 200_000 };
    const obscure = { ...popular, solvedCount: 1_000 };

    expect(problemScore("2026-12-31", popular)).toBeGreaterThan(problemScore("2026-12-31", obscure));
  });

  it("goes a little easier on a tag picked in the last 2 days", () => {
    const base = choose().slice(0, 3).map((pick) => pick.tag);
    const varied = choose({ recentTags: new Set(["graphs"]) }, [{ slot: 1, kind: "weak" }]);

    expect(base[0]).toBe("graphs");
    // graphs scores 0.55 against math's 0.5: ×0.7 puts math ahead.
    expect(varied[0]?.tag).toBe("math");
  });

  it("falls back to tags with fewer attempts, then any tag, when too few have enough evidence", () => {
    const sparse = choose({ stats: [cell("math", 1500, 1, 0, 0)] }, [{ slot: 1, kind: "weak" }, { slot: 2, kind: "weak" }]);

    expect(sparse).toHaveLength(2);
    expect(sparse[0]?.tag).toBe("math");
    expect(sparse[1]?.reason).toMatch(/not tried near this level yet|practised/);
  });

  it("widens the levels by one each way when a band has nothing", () => {
    const only1700 = BASE.candidates.filter((candidate) => candidate.rating === 1700);
    const picks = choose({ candidates: only1700 }, [{ slot: 1, kind: "weak" }]);

    // The weak band is 1500-1600; only with one more level (1700) is there anything.
    expect(picks).toHaveLength(1);
    expect(picks[0]?.problemId).toContain("-1700-");
  });

  it("leaves a slot empty when nothing fits it, and picks the rest", () => {
    const picks = choose({ candidates: problems("graphs", 1500, 6) });

    expect(picks.map((pick) => pick.slot)).toEqual([1]);
  });

  it("picks nothing from nothing", () => {
    expect(choose({ candidates: [] })).toEqual([]);
  });

  it("keeps a reason within what the table holds", () => {
    for (const pick of choose()) expect(pick.reason.length).toBeLessThanOrEqual(200);
  });
});

describe("hashUnit", () => {
  it("is the same for the same text, within [0, 1), and spread out", () => {
    expect(hashUnit("2026-12-31:1985F")).toBe(hashUnit("2026-12-31:1985F"));
    const values = Array.from({ length: 200 }, (_, index) => hashUnit(`2026-12-31:${index}A`));
    expect(values.every((value) => value >= 0 && value < 1)).toBe(true);
    expect(new Set(values).size).toBe(200);
    expect(values.filter((value) => value < 0.5).length).toBeGreaterThan(70);
  });
});
