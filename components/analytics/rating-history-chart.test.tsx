import { describe, expect, test } from "vitest";
import { buildRatingHistory, type RatingHistory, type RatingPoint } from "@/lib/analytics/rating-history";
import { classesAround, renderHtml, rootClasses, textOf } from "@/test/render";
import { RatingHistoryChart, RatingTooltip } from "./rating-history-chart";

const HISTORY = buildRatingHistory([
  {
    contest_id: "2100",
    contest_name: "Codeforces Round 1000 (Div. 2)",
    rank: 1204,
    old_rating: 1450,
    new_rating: 1579,
    rated_at: "2026-05-12T17:05:00+00:00",
  },
  {
    contest_id: "2105",
    contest_name: "Codeforces Round 1002 (Div. 2)",
    rank: 4012,
    old_rating: 1579,
    new_rating: 1493,
    rated_at: "2026-05-12T20:00:00+00:00",
  },
]) as RatingHistory;

const [ROSE, FELL] = HISTORY.points as [RatingPoint, RatingPoint];

function tooltip(point: RatingPoint, active = true): string {
  return renderHtml(<RatingTooltip active={active} payload={[{ payload: point }]} />);
}

describe("RatingTooltip", () => {
  test("leads with the new rating and the change, then the rank, the contest, the place and the day", () => {
    expect(textOf(tooltip(FELL))).toBe(
      "1493 \u221286SpecialistCodeforces Round 1002 (Div. 2)Rank 4012 · Wed 13 May 2026",
    );
  });

  test("colours the rating by its rank and the change by its direction", () => {
    expect(classesAround(tooltip(FELL), "1493")).toContain("text-rank-specialist");
    expect(classesAround(tooltip(FELL), "\u221286")).toContain("text-bad");
    expect(classesAround(tooltip(ROSE), "+129")).toContain("text-ok");
  });

  test("is a live region, so a contest reached with the arrow keys is read out", () => {
    expect(tooltip(FELL)).toMatch(/^<div role="status" aria-live="assertive" class="[^"]*border/);
  });

  test("keeps the empty live region while no contest is under the pointer, so the next one is announced", () => {
    const EMPTY = '<div role="status" aria-live="assertive"></div>';

    expect(tooltip(FELL, false)).toBe(EMPTY);
    expect(renderHtml(<RatingTooltip active payload={[]} />)).toBe(EMPTY);
  });
});

describe("RatingHistoryChart", () => {
  test("holds the chart's height on the server, before Recharts can measure its width", () => {
    const html = renderHtml(<RatingHistoryChart history={HISTORY} />);

    expect(html).not.toContain("<svg");
    expect(rootClasses(html)).toEqual(expect.arrayContaining(["h-52", "sm:h-64"]));
  });

  test("pulses in its box until Recharts has drawn into it, so the skeleton never gives way to a blank", () => {
    expect(rootClasses(renderHtml(<RatingHistoryChart history={HISTORY} />))).toEqual(
      expect.arrayContaining(["not-has-[svg]:bg-surface-active", "motion-safe:not-has-[svg]:animate-pulse"]),
    );
  });
});
