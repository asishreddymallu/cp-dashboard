import { describe, expect, test } from "vitest";
import {
  buildRatingHistory,
  type RatingChangeRow,
  type RatingHistory,
} from "@/lib/analytics/rating-history";
import { classesAround, renderHtml, rootClasses, textOf } from "@/test/render";
import { RatingHistoryFigure } from "./rating-history-figure";

const ROSE: RatingChangeRow = {
  contest_id: "2100",
  contest_name: "Codeforces Round 1000 (Div. 2)",
  rank: 1204,
  old_rating: 1450,
  new_rating: 1579,
  rated_at: "2026-05-12T17:05:00+00:00",
};
const FELL: RatingChangeRow = {
  contest_id: "2105",
  contest_name: "Codeforces Round 1002 (Div. 2)",
  rank: 4012,
  old_rating: 1579,
  new_rating: 1493,
  rated_at: "2026-05-12T20:00:00+00:00",
};

function figure(rows: RatingChangeRow[]): string {
  return renderHtml(<RatingHistoryFigure history={buildRatingHistory(rows) as RatingHistory} />);
}

function captionOf(html: string): string {
  return textOf(html.match(/<figcaption[\s\S]*?<\/figcaption>/)?.[0] ?? "");
}

/** The table's rows, each cell followed by "|". */
function tableRows(html: string): string[] {
  const table = html.match(/<table class="sr-only">[\s\S]*<\/table>/)?.[0] ?? "";
  return [...table.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(([, row]) =>
    textOf((row ?? "").replace(/<\/t[dh]>/g, "|")),
  );
}

describe("RatingHistoryFigure", () => {
  test("sums the chart up in its caption: the rating now, the peak and the contests", () => {
    const html = figure([ROSE, FELL]);

    expect(captionOf(html)).toBe("1493 now, peak 1579, 2 rated contests");
    expect(classesAround(html, "1579")).toContain("text-rank-specialist");
  });

  test("says when the rating now is the highest yet", () => {
    expect(captionOf(figure([ROSE]))).toBe("1579 now, the highest yet, 1 rated contest");
  });

  test("lists every contest for screen readers in a table, oldest first", () => {
    expect(tableRows(figure([FELL, ROSE]))).toEqual([
      "Date|Contest|Rank|Rating|Change|",
      "Tue 12 May 2026|Codeforces Round 1000 (Div. 2)|1204|1579 Specialist|+129|",
      "Wed 13 May 2026|Codeforces Round 1002 (Div. 2)|4012|1493 Specialist|\u221286|",
    ]);
  });

  test("holds that table, so the card clips its width on a phone instead of the page scrolling sideways", () => {
    expect(rootClasses(figure([ROSE]))).toContain("relative");
  });
});
