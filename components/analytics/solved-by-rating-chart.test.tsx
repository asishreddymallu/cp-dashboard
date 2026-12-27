import { describe, expect, test } from "vitest";
import { buildSolvedByRating, type SolvedBar } from "@/lib/analytics/solved-by-rating";
import { classesAround, renderHtml, rootClasses, textOf } from "@/test/render";
import { SolvedByRatingChart, SolvedTooltip } from "./solved-by-rating-chart";

const { bars } = buildSolvedByRating([
  { rating: 1200, attempted: 30, solved: 23 },
  { rating: 1000, attempted: 5, solved: 1 },
]);
const PUPIL = bars.at(-1) as SolvedBar;

describe("SolvedTooltip", () => {
  test("leads with the count, then the rating in its rank colour and the rank", () => {
    const html = renderHtml(<SolvedTooltip active payload={[{ payload: PUPIL }]} />);

    expect(textOf(html)).toBe("23 solved1200 · Pupil");
    expect(classesAround(html, "1200")).toContain("text-rank-pupil");
  });

  test("shows nothing while no bar is under the pointer", () => {
    expect(renderHtml(<SolvedTooltip active={false} payload={[{ payload: PUPIL }]} />)).toBe("");
    expect(renderHtml(<SolvedTooltip active payload={[]} />)).toBe("");
  });
});

describe("SolvedByRatingChart", () => {
  test("holds the chart's height on the server, before Recharts can measure its width", () => {
    const html = renderHtml(<SolvedByRatingChart bars={bars} />);

    expect(html).not.toContain("<svg");
    expect(rootClasses(html)).toEqual(expect.arrayContaining(["h-48", "sm:h-56"]));
  });
});
