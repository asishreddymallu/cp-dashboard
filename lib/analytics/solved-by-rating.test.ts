import { describe, expect, test } from "vitest";
import { barLabels, buildSolvedByRating, type SolvedByRatingRow } from "./solved-by-rating";

function row(rating: number | null, solved: number, attempted = solved): SolvedByRatingRow {
  return { rating, attempted, solved };
}

describe("barLabels", () => {
  /** A bar for every 100 from `from` to `to`. */
  const bars = (from: number, to: number) =>
    buildSolvedByRating(
      Array.from({ length: (to - from) / 100 + 1 }, (_, index) => row(from + index * 100, 1)),
    ).bars;

  test("labels every bar when they all fit", () => {
    expect(barLabels(bars(800, 1800), 12)).toEqual([
      800, 900, 1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700, 1800,
    ]);
  });

  test("labels every 200, 400, 800 or 1600 instead, the closest spacing that fits", () => {
    expect(barLabels(bars(800, 1800), 5)).toEqual([800, 1200, 1600]);
    expect(barLabels(bars(800, 3500), 12)).toEqual([800, 1200, 1600, 2000, 2400, 2800, 3200]);
    expect(barLabels(bars(800, 3500), 5)).toEqual([800, 1600, 2400, 3200]);
  });

  test("labels a lone bar", () => {
    expect(barLabels(bars(900, 900), 5)).toEqual([900]);
  });

  test("labels nothing when nothing fits", () => {
    expect(barLabels([], 5)).toEqual([]);
    expect(barLabels(bars(800, 1800), 0)).toEqual([]);
  });
});

describe("buildSolvedByRating", () => {
  test("has a bar for every 100 from the lowest to the highest rating solved, in its rank's colour", () => {
    const { bars } = buildSolvedByRating([row(1200, 3), row(800, 5), row(1000, 2)]);

    expect(bars).toEqual([
      { rating: 800, solved: 5, band: "newbie", rankTitle: "Newbie" },
      { rating: 900, solved: 0, band: "newbie", rankTitle: "Newbie" },
      { rating: 1000, solved: 2, band: "newbie", rankTitle: "Newbie" },
      { rating: 1100, solved: 0, band: "newbie", rankTitle: "Newbie" },
      { rating: 1200, solved: 3, band: "pupil", rankTitle: "Pupil" },
    ]);
  });

  test("names each bar's rank the way Codeforces does", () => {
    const { bars } = buildSolvedByRating([row(1900, 1), row(2000, 1)]);

    expect(bars.map(({ band, rankTitle }) => [band, rankTitle])).toEqual([
      ["candidate-master", "Candidate Master"],
      ["candidate-master", "Candidate Master"],
    ]);
  });

  test("counts a rating off the 100s with the 100 below it", () => {
    expect(buildSolvedByRating([row(800, 2), row(850, 1)]).bars).toEqual([
      { rating: 800, solved: 3, band: "newbie", rankTitle: "Newbie" },
    ]);
  });

  test("doesn't stretch the axis for ratings attempted but never solved", () => {
    const { bars } = buildSolvedByRating([row(800, 2), row(2000, 0, 1)]);

    expect(bars.map(({ rating }) => rating)).toEqual([800]);
  });

  test("totals the rated solves and counts the unrated ones apart", () => {
    const solved = buildSolvedByRating([row(800, 2), row(1500, 4), row(null, 3, 5)]);

    expect(solved.rated).toBe(6);
    expect(solved.unrated).toBe(3);
  });

  test("names the rating with the most solves, the higher one if two tie", () => {
    expect(buildSolvedByRating([row(800, 4), row(1200, 4), row(1000, 1)]).most).toEqual({
      rating: 1200,
      solved: 4,
      band: "pupil",
      rankTitle: "Pupil",
    });
  });

  test("is empty before the first rated solve", () => {
    expect(buildSolvedByRating([])).toEqual({ bars: [], rated: 0, unrated: 0, most: null });
    expect(buildSolvedByRating([row(null, 2), row(1600, 0, 3)])).toEqual({
      bars: [],
      rated: 0,
      unrated: 2,
      most: null,
    });
  });
});
