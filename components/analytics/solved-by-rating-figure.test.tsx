import { describe, expect, test } from "vitest";
import { buildSolvedByRating, type SolvedByRatingRow } from "@/lib/analytics/solved-by-rating";
import { classesAround, renderHtml, rootClasses, textOf } from "@/test/render";
import { SolvedByRatingFigure } from "./solved-by-rating-figure";

const ROWS: SolvedByRatingRow[] = [
  { rating: 1200, attempted: 30, solved: 23 },
  { rating: 1000, attempted: 5, solved: 1 },
  { rating: null, attempted: 4, solved: 3 },
];

function figure(rows: SolvedByRatingRow[]): string {
  return renderHtml(<SolvedByRatingFigure solved={buildSolvedByRating(rows)} />);
}

function captionOf(html: string): string {
  return textOf(html.match(/<figcaption[\s\S]*?<\/figcaption>/)?.[0] ?? "");
}

describe("SolvedByRatingFigure", () => {
  test("sums the histogram up in its caption: the rated solves and the rating with the most", () => {
    const html = figure(ROWS);

    expect(captionOf(html)).toBe("24 rated problems solved, most at 1200 (23)");
    expect(classesAround(html, "1200")).toContain("text-rank-pupil");
  });

  test("says how many unrated solves the bars leave out", () => {
    expect(textOf(figure(ROWS))).toContain("Not shown: 3 solved problems without a Codeforces rating.");
    expect(textOf(figure(ROWS.slice(0, 2)))).not.toContain("Not shown");
  });

  test("speaks of one problem in the singular", () => {
    const html = figure([
      { rating: 1000, attempted: 1, solved: 1 },
      { rating: null, attempted: 1, solved: 1 },
    ]);

    expect(captionOf(html)).toBe("1 rated problem solved, most at 1000 (1)");
    expect(textOf(html)).toContain("Not shown: 1 solved problem without a Codeforces rating.");
  });

  test("lists every rating for screen readers in a table", () => {
    const table = figure(ROWS).match(/<table class="sr-only">[\s\S]*<\/table>/)?.[0] ?? "";
    const rows = [...table.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(([, row]) =>
      textOf((row ?? "").replace(/<\/t[dh]>/g, "|")),
    );

    expect(rows).toEqual(["Rating|Solved|", "1000|1|", "1100|0|", "1200|23|"]);
  });

  test("holds that table, so the card clips its width on a phone instead of the page scrolling sideways", () => {
    expect(rootClasses(figure(ROWS))).toContain("relative");
  });
});
