import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { formatRatingChange, RATING_BANDS, rankColor, rankForRating, type RatingBand } from "./rating";

describe("rankColor", () => {
  const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

  test.each(RATING_BANDS.map(({ band }) => band))(
    "paints %s with its rank colour token, which globals.css defines",
    (band) => {
      const token = rankColor(band).match(/^var\((--[\w-]+)\)$/)?.[1];

      expect(token).toBe(`--color-rank-${band}`);
      expect(css).toMatch(new RegExp(`^\\s*${token}:\\s*#[0-9a-f]{6};`, "m"));
    },
  );
});

describe("formatRatingChange", () => {
  test.each([
    [38, "+38"],
    [-86, "\u221286"],
    [0, "±0"],
  ])("writes %i as %s, with a true minus sign", (change, text) => {
    expect(formatRatingChange(change)).toBe(text);
  });
});

describe("rankForRating", () => {
  // Each Codeforces rank boundary: the last rating of one rank, then the first
  // of the next. Titles are Codeforces' own; bands are the 7 DESIGN.md colours.
  test.each<[number, string, RatingBand]>([
    [1199, "Newbie", "newbie"],
    [1200, "Pupil", "pupil"],
    [1399, "Pupil", "pupil"],
    [1400, "Specialist", "specialist"],
    [1599, "Specialist", "specialist"],
    [1600, "Expert", "expert"],
    [1899, "Expert", "expert"],
    [1900, "Candidate Master", "candidate-master"],
    [2099, "Candidate Master", "candidate-master"],
    [2100, "Master", "master"],
    [2299, "Master", "master"],
    [2300, "International Master", "master"],
    [2399, "International Master", "master"],
    [2400, "Grandmaster", "grandmaster"],
    [2599, "Grandmaster", "grandmaster"],
    [2600, "International Grandmaster", "grandmaster"],
    [2999, "International Grandmaster", "grandmaster"],
    [3000, "Legendary Grandmaster", "grandmaster"],
  ])("%i is %s, in the %s colour band", (rating, title, band) => {
    expect(rankForRating(rating)).toEqual({ title, band });
  });

  test("ratings far above 3000, Infinity included, stay Legendary Grandmaster", () => {
    for (const rating of [4000, Number.POSITIVE_INFINITY]) {
      expect(rankForRating(rating)).toEqual({ title: "Legendary Grandmaster", band: "grandmaster" });
    }
  });

  test("low, zero, negative and -Infinity ratings are Newbie", () => {
    for (const rating of [800, 0, -50, Number.NEGATIVE_INFINITY]) {
      expect(rankForRating(rating)).toEqual({ title: "Newbie", band: "newbie" });
    }
  });

  test("a rating that isn't a number falls back to Newbie instead of throwing", () => {
    expect(rankForRating(Number.NaN)).toEqual({ title: "Newbie", band: "newbie" });
  });
});

describe("RATING_BANDS", () => {
  test("lists the 7 colour bands from lowest to highest, each up to where the next begins", () => {
    expect(RATING_BANDS).toEqual([
      { band: "newbie", min: Number.NEGATIVE_INFINITY, max: 1200 },
      { band: "pupil", min: 1200, max: 1400 },
      { band: "specialist", min: 1400, max: 1600 },
      { band: "expert", min: 1600, max: 1900 },
      { band: "candidate-master", min: 1900, max: 2100 },
      { band: "master", min: 2100, max: 2400 },
      { band: "grandmaster", min: 2400, max: Number.POSITIVE_INFINITY },
    ]);
  });

  test.each(RATING_BANDS.map((range) => [range.band, range] as const))(
    "agrees with rankForRating at both ends of %s",
    (band, { min, max }) => {
      const lowest = Number.isFinite(min) ? min : 0;
      const highest = Number.isFinite(max) ? max - 1 : 4000;
      expect(rankForRating(lowest).band).toBe(band);
      expect(rankForRating(highest).band).toBe(band);
    },
  );
});
