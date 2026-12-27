import { describe, expect, test } from "vitest";
import { buildTagGrid, toneFor, WEAK_MIN_ATTEMPTED, WEAKEST_COUNT, type TagRatingRow } from "./tag-grid";

function row(tag: string, rating: number, attempted: number, solved: number, wrong = 0): TagRatingRow {
  return { tag, rating, attempted, solved, wrong_before_solve: wrong };
}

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
    const grid = buildTagGrid(ROWS, 0);

    expect(grid.columns).toEqual([800, 900, 1000, 1100, 1200]);
    expect(grid.rows.map(({ tag, attempted }) => [tag, attempted])).toEqual([
      ["greedy", 14],
      ["math", 8],
      ["implementation", 3],
      ["dp", 2],
    ]);
  });

  test("lines each tag's cells up with the columns, leaving bands it hasn't attempted empty", () => {
    const greedy = buildTagGrid(ROWS, 0).rows[0];

    expect(greedy?.cells.map((cell) => cell?.rating ?? null)).toEqual([800, null, 1000, null, null]);
  });

  test("works out each cell's solve rate, average wrong tries per solve and tone", () => {
    const [greedy, math] = buildTagGrid(ROWS, 0).rows;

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
    const grid = buildTagGrid(ROWS, 0);

    expect(grid.weakest.map(({ tag, rating }) => `${tag} ${rating}`)).toEqual([
      "math 1200",
      "greedy 1000",
      "math 800",
      "greedy 800",
    ]);
    const marked = grid.rows.flatMap((tagRow) => tagRow.cells.filter((cell) => cell?.weak));
    expect(marked).toHaveLength(4);
  });

  test(`never calls a cell weak below ${WEAK_MIN_ATTEMPTED} attempts, or when everything there is solved`, () => {
    const grid = buildTagGrid(ROWS, 0);

    const dp = grid.rows.find(({ tag }) => tag === "dp");
    const implementation = grid.rows.find(({ tag }) => tag === "implementation");
    expect(dp?.cells[4]).toMatchObject({ attempted: 2, solveRate: 0, weak: false });
    expect(implementation?.cells[1]).toMatchObject({ solveRate: 1, avgWrong: 4 / 3, weak: false });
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
      0,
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

    const grid = buildTagGrid(rows, 0);

    expect(grid.weakest).toHaveLength(WEAKEST_COUNT);
    expect(grid.rows.flatMap((tagRow) => tagRow.cells).filter((cell) => cell?.weak)).toHaveLength(
      WEAKEST_COUNT,
    );
  });

  test("passes on how many unrated problems it leaves out", () => {
    expect(buildTagGrid(ROWS, 6).unrated).toBe(6);
  });

  test("is empty before anything is attempted", () => {
    expect(buildTagGrid([], 2)).toEqual({ columns: [], rows: [], weakest: [], unrated: 2 });
  });
});
