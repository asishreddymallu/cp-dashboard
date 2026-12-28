import type { ReactElement } from "react";
import { describe, expect, test } from "vitest";
import { buildActivity } from "@/lib/analytics/activity";
import { buildRatingHistory } from "@/lib/analytics/rating-history";
import { buildSolvedByRating } from "@/lib/analytics/solved-by-rating";
import { buildTagGrid } from "@/lib/analytics/tag-grid";
import { allClasses, renderHtml, rootClasses, textOf } from "@/test/render";
import {
  ActivityBody,
  ActivitySkeleton,
  RatingHistoryBody,
  RatingHistorySkeleton,
  SolvedByRatingBody,
  SolvedByRatingSkeleton,
  TagGridBody,
  TagGridSkeleton,
} from "./analytics-cards";

// Friday 25 December 2026, 16:00 in India.
const NOW = Date.parse("2026-12-25T10:30:00.000Z");

const HISTORY = buildRatingHistory([
  {
    contest_id: "2100",
    contest_name: "Codeforces Round 1000 (Div. 2)",
    rank: 1204,
    old_rating: 1450,
    new_rating: 1579,
    rated_at: "2026-05-12T17:05:00+00:00",
  },
]);
const NONE_LEFT_OUT = { unrated: 0, untagged: 0 };
const GRID = buildTagGrid(
  [{ tag: "dp", rating: 1500, attempted: 4, solved: 1, wrong_before_solve: 3 }],
  NONE_LEFT_OUT,
);
const SOLVED = buildSolvedByRating([{ rating: 1200, attempted: 3, solved: 2 }]);
const ACTIVITY = buildActivity([{ day: "2026-12-24", accepted: 2 }], NOW);

function failed(what: string) {
  return { ok: false as const, error: `Couldn't read ${what}: Supabase didn't answer.` };
}

describe("card bodies", () => {
  test.each([
    ["rating history", <RatingHistoryBody key="r" load={{ ok: true, data: HISTORY }} />, "rated contest"],
    ["tag grid", <TagGridBody key="t" load={{ ok: true, data: GRID }} />, "1 tag tried"],
    ["solves by rating", <SolvedByRatingBody key="s" load={{ ok: true, data: SOLVED }} />, "rated problems solved"],
    ["activity", <ActivityBody key="a" load={{ ok: true, data: ACTIVITY }} />, "2 accepted on 1 day"],
  ])("the %s settles in once it loads, unless motion is reduced", (_, body: ReactElement, text) => {
    const html = renderHtml(body);

    expect(textOf(html)).toContain(text);
    expect(rootClasses(html)).toContain("motion-safe:animate-chip-in");
  });

  test("a later card settles in a step after the one above it", () => {
    const first = renderHtml(<RatingHistoryBody load={{ ok: true, data: HISTORY }} />);
    const third = renderHtml(<SolvedByRatingBody load={{ ok: true, data: SOLVED }} order={2} />);

    expect(first).not.toMatch(/^<div[^>]*style=/);
    expect(third).toMatch(/^<div[^>]*style="animation-delay:60ms"/);
  });

  test.each([
    ["the rating history", <RatingHistoryBody key="r" load={failed("the rating history")} />],
    ["the tag and rating stats", <TagGridBody key="t" load={failed("the tag and rating stats")} />],
    ["the solves by rating", <SolvedByRatingBody key="s" load={failed("the solves by rating")} />],
    ["the daily activity", <ActivityBody key="a" load={failed("the daily activity")} />],
  ])("says when %s couldn't be read, with an icon and words, never colour alone", (what, body: ReactElement) => {
    const html = renderHtml(body);

    expect(textOf(html)).toBe(`Couldn't read ${what}: Supabase didn't answer.`);
    expect(html).toContain('data-icon="cross"');
    expect(allClasses(html)).toContain("text-bad");
  });

  test("before any rated contest, says so instead of drawing an empty chart", () => {
    const html = renderHtml(<RatingHistoryBody load={{ ok: true, data: null }} />);

    expect(textOf(html)).toBe("No rated contests yet.");
    expect(html).not.toContain("<figure");
  });

  test("before any rated problem is tried, says so, and how many problems it leaves out", () => {
    const grid = (unrated: number, untagged: number) =>
      renderHtml(<TagGridBody load={{ ok: true, data: buildTagGrid([], { unrated, untagged }) }} />);

    expect(textOf(grid(0, 0))).toBe("No rated problems tried yet.");
    expect(textOf(grid(2, 0))).toBe(
      "No rated problems tried yet.Not shown: 2 tried problems without a Codeforces rating.",
    );
  });

  test("doesn't claim nothing rated was tried when the rated ones had no topic tag", () => {
    const html = renderHtml(<TagGridBody load={{ ok: true, data: buildTagGrid([], { unrated: 0, untagged: 1 }) }} />);

    expect(textOf(html)).toBe(
      "No rated problems with a topic tag tried yet.Not shown: 1 tried problem with no topic tag.",
    );
  });

  test("before any rated problem is solved, says so, and how many unrated solves it leaves out", () => {
    const none = renderHtml(<SolvedByRatingBody load={{ ok: true, data: buildSolvedByRating([]) }} />);
    const unrated = renderHtml(
      <SolvedByRatingBody
        load={{
          ok: true,
          data: buildSolvedByRating([
            { rating: null, attempted: 1, solved: 1 },
            { rating: 1400, attempted: 2, solved: 0 },
          ]),
        }}
      />,
    );

    expect(textOf(none)).toBe("No rated problems solved yet.");
    expect(textOf(unrated)).toBe(
      "No rated problems solved yet.Not shown: 1 solved problem without a Codeforces rating.",
    );
  });

  test("draws the activity year even before the first Accepted", () => {
    const html = renderHtml(<ActivityBody load={{ ok: true, data: buildActivity([], NOW) }} />);

    expect(textOf(html)).toContain("Nothing accepted since Mon 22 Dec 2025");
    expect(html).toContain('role="grid"');
  });
});

describe("skeletons", () => {
  test.each([
    ["rating history", <RatingHistorySkeleton key="r" />, ["h-52", "sm:h-64"]],
    ["solves by rating", <SolvedByRatingSkeleton key="s" />, ["h-48", "sm:h-56"]],
    ["activity", <ActivitySkeleton key="a" />, ["aspect-[53/8]", "h-232"]],
  ])("the %s skeleton holds the chart's own height, so nothing jumps", (_, skeleton: ReactElement, heights) => {
    expect(allClasses(renderHtml(skeleton))).toEqual(expect.arrayContaining(heights));
  });

  test.each([
    ["rating history", <RatingHistorySkeleton key="r" />],
    ["tag grid", <TagGridSkeleton key="t" />],
    ["solves by rating", <SolvedByRatingSkeleton key="s" />],
    ["activity", <ActivitySkeleton key="a" />],
  ])("the %s skeleton is hidden from screen readers and pulses only when motion is allowed", (_, skeleton: ReactElement) => {
    const html = renderHtml(skeleton);

    expect(html).toMatch(/^<div aria-hidden="true"/);
    expect(allClasses(html)).toContain("motion-safe:animate-pulse");
    expect(allClasses(html)).not.toContain("animate-pulse");
  });
});
