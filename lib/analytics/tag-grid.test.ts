import { describe, expect, test } from "vitest";
import {
  buildTagGrid,
  formatAvgWrong,
  formatSolveRate,
  toneFor,
  toneRange,
  TONES,
  WEAK_MIN_ATTEMPTED,
  WEAKEST_COUNT,
  type TagRatingRow,
} from "./tag-grid";

function row(tag: string, rating: number, attempted: number, solved: number, wrong = 0): TagRatingRow {
  return { tag, rating, attempted, solved, wrong_before_solve: wrong };
}

const NONE_LEFT_OUT = { unrated: 0, untagged: 0 };

describe("toneFor", () => {
  test.each([
    [0, "bad"],
    [0.39, "bad"],
    [0.4, "warn"],
    [0.6, "warn"],
    [0.61, "ok"],
    [1, "ok"],
  ] as const)("a solve rate of %s is %s", (rate, tone) => {
    expect(toneFor(rate)).toBe(tone);
  });

  test("goes by the whole percentage a cell shows, so its tint never contradicts it", () => {
    // 17 of 43 shows as 40%, 26 of 43 as 60%: both warn, like every other 40% and 60%.
    expect(toneFor(17 / 43)).toBe("warn");
    expect(toneFor(26 / 43)).toBe("warn");
    expect(toneFor(0.394)).toBe("bad");
    expect(toneFor(0.605)).toBe("ok");
    for (let solved = 0; solved <= 200; solved += 1) {
      const rate = solved / 200;
      const shown = Number.parseInt(formatSolveRate(rate), 10);
      expect(toneFor(rate)).toBe(toneFor(shown / 100));
    }
  });
});

describe("buildTagGrid", () => {
  const ROWS = [
    row("math", 1200, 3, 0),
    row("dp", 1200, 2, 0),
    row("greedy", 800, 10, 9, 3),
    row("implementation", 900, 3, 3, 4),
    row("math", 800, 5, 2, 1),
    row("greedy", 1000, 4, 1, 2),
  ];

  test("puts the most attempted tags first, with a column for every band between the lowest and highest", () => {
    const grid = buildTagGrid(ROWS, NONE_LEFT_OUT);

    expect(grid.columns).toEqual([800, 900, 1000, 1100, 1200]);
    expect(grid.rows.map(({ tag, attempted }) => [tag, attempted])).toEqual([
      ["greedy", 14],
      ["math", 8],
      ["implementation", 3],
      ["dp", 2],
    ]);
  });

  test("lines each tag's cells up with the columns, leaving bands it hasn't attempted empty", () => {
    const greedy = buildTagGrid(ROWS, NONE_LEFT_OUT).rows[0];

    expect(greedy?.cells.map((cell) => cell?.rating ?? null)).toEqual([800, null, 1000, null, null]);
  });

  test("works out each cell's solve rate, average wrong tries per solve and tone", () => {
    const [greedy, math] = buildTagGrid(ROWS, NONE_LEFT_OUT).rows;

    expect(greedy?.cells[0]).toMatchObject({
      tag: "greedy",
      rating: 800,
      attempted: 10,
      solved: 9,
      solveRate: 0.9,
      avgWrong: 3 / 9,
      tone: "ok",
    });
    expect(math?.cells[0]).toMatchObject({ solveRate: 0.4, avgWrong: 0.5, tone: "warn" });
    // Nothing solved: there are no solves to average over.
    expect(math?.cells[4]).toMatchObject({ solveRate: 0, avgWrong: null, tone: "bad" });
  });

  test("lists the weakest cells with enough attempts, lowest solve rate first, and marks them", () => {
    const grid = buildTagGrid(ROWS, NONE_LEFT_OUT);

    expect(grid.weakest.map(({ tag, rating }) => `${tag} ${rating}`)).toEqual([
      "math 1200",
      "greedy 1000",
      "math 800",
    ]);
    const marked = grid.rows.flatMap((tagRow) => tagRow.cells.filter((cell) => cell?.weak));
    expect(marked).toHaveLength(3);
  });

  test(`never calls a cell weak below ${WEAK_MIN_ATTEMPTED} attempts, or when it solves over 60%`, () => {
    const grid = buildTagGrid(ROWS, NONE_LEFT_OUT);

    const dp = grid.rows.find(({ tag }) => tag === "dp");
    const greedy = grid.rows.find(({ tag }) => tag === "greedy");
    const implementation = grid.rows.find(({ tag }) => tag === "implementation");
    expect(dp?.cells[4]).toMatchObject({ attempted: 2, solveRate: 0, weak: false });
    // Even with fewer weak candidates than the list has room for.
    expect(greedy?.cells[0]).toMatchObject({ attempted: 10, solveRate: 0.9, weak: false });
    expect(implementation?.cells[1]).toMatchObject({ solveRate: 1, avgWrong: 4 / 3, weak: false });
  });

  test("can call a cell weak right up to a 60% solve rate", () => {
    const grid = buildTagGrid([row("games", 1400, 5, 3), row("games", 1500, 3, 2)], NONE_LEFT_OUT);

    expect(grid.weakest.map(({ rating, solveRate }) => [rating, solveRate])).toEqual([[1400, 0.6]]);
  });

  test("can call a cell weak when it shows 60%, though its exact rate is a little over", () => {
    const grid = buildTagGrid([row("games", 1400, 43, 26)], NONE_LEFT_OUT);

    expect(grid.weakest.map(({ rating }) => rating)).toEqual([1400]);
  });

  test("breaks ties by more wrong tries per solve, then more attempts, then tag and rating", () => {
    const grid = buildTagGrid(
      [
        row("b", 1100, 4, 2, 2),
        row("a", 1100, 4, 2, 6),
        row("c", 1000, 3, 0),
        row("d", 1000, 6, 0),
        row("e", 1200, 3, 0),
        row("e", 1000, 3, 0),
      ],
      NONE_LEFT_OUT,
    );

    expect(grid.weakest.map(({ tag, rating }) => `${tag} ${rating}`)).toEqual([
      "d 1000",
      "c 1000",
      "e 1000",
      "e 1200",
      "a 1100",
    ]);
  });

  test(`keeps only the ${WEAKEST_COUNT} weakest`, () => {
    const rows = Array.from({ length: WEAKEST_COUNT + 2 }, (_, n) => row(`tag${n}`, 800, 5, n % 5));

    const grid = buildTagGrid(rows, NONE_LEFT_OUT);

    expect(grid.weakest).toHaveLength(WEAKEST_COUNT);
    expect(grid.rows.flatMap((tagRow) => tagRow.cells).filter((cell) => cell?.weak)).toHaveLength(
      WEAKEST_COUNT,
    );
  });

  test("passes on how many problems it leaves out: unrated, and rated with no topic tag", () => {
    expect(buildTagGrid(ROWS, { unrated: 6, untagged: 2 })).toMatchObject({ unrated: 6, untagged: 2 });
  });

  test("is empty before anything is attempted", () => {
    expect(buildTagGrid([], { unrated: 2, untagged: 1 })).toEqual({
      columns: [],
      rows: [],
      weakest: [],
      unrated: 2,
      untagged: 1,
    });
  });
});

describe("formatSolveRate", () => {
  test.each([
    [0, "0%"],
    [0.25, "25%"],
    [2 / 3, "67%"],
    [1, "100%"],
  ] as const)("shows %s as %s", (rate, text) => {
    expect(formatSolveRate(rate)).toBe(text);
  });

  test("never rounds a partial solve rate to 0% or 100%", () => {
    expect(formatSolveRate(1 / 250)).toBe("1%");
    expect(formatSolveRate(249 / 250)).toBe("99%");
  });
});

describe("formatAvgWrong", () => {
  test.each([
    [0, "0.0"],
    [1 / 3, "0.3"],
    [4 / 3, "1.3"],
    [2, "2.0"],
  ] as const)("shows %s wrong attempts per solve as %s", (avgWrong, text) => {
    expect(formatAvgWrong(avgWrong)).toBe(text);
  });
});

describe("toneRange", () => {
  test("names each tone's solve rates, lowest first, matching toneFor", () => {
    expect(TONES.map(toneRange)).toEqual(["under 40%", "40–60%", "over 60%"]);
    expect(TONES.map((tone) => toneFor({ bad: 0.39, warn: 0.5, ok: 0.61 }[tone]))).toEqual(TONES);
  });
});
