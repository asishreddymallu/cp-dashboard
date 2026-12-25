import { describe, expect, test } from "vitest";
import { rankForRating, type RatingBand } from "./rating";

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
