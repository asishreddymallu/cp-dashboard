import { describe, expect, test } from "vitest";
import { buildActivity } from "@/lib/analytics/activity";
import { renderHtml, rootClasses, textOf } from "@/test/render";
import { ActivityFigure } from "./activity-figure";

// Friday 25 December 2026, 16:00 in India.
const NOW = Date.parse("2026-12-25T10:30:00.000Z");

function figure(rows: { day: string; accepted: number }[]): string {
  return renderHtml(<ActivityFigure activity={buildActivity(rows, NOW)} />);
}

function captionOf(html: string): string {
  return textOf(html.match(/<figcaption[\s\S]*?<\/figcaption>/)?.[0] ?? "");
}

describe("ActivityFigure", () => {
  test("sums the weeks up in its caption: since when, how much, on how many days, and the busiest", () => {
    const html = figure([
      { day: "2026-05-12", accepted: 9 },
      { day: "2026-12-24", accepted: 3 },
    ]);

    // The heatmap's first day: the Monday 52 weeks before this week's.
    expect(captionOf(html)).toBe("12 accepted on 2 days since Mon 22 Dec 2025, most on Tue 12 May 2026 (9)");
  });

  test("speaks of one day in the singular", () => {
    expect(captionOf(figure([{ day: "2026-12-24", accepted: 1 }]))).toBe(
      "1 accepted on 1 day since Mon 22 Dec 2025, most on Thu 24 Dec 2026 (1)",
    );
  });

  test("says when nothing was accepted, and still draws the empty weeks", () => {
    const html = figure([]);

    expect(captionOf(html)).toBe("Nothing accepted since Mon 22 Dec 2025");
    expect(html).toContain('role="grid"');
  });

  test("keys the shades for sighted readers: none, then 1, 2–3, 4–5 and 6 or more a day", () => {
    const legend = figure([]).match(/<p aria-hidden="true"[\s\S]*?<\/p>/)?.[0] ?? "";

    expect([...legend.matchAll(/<span class="font-mono">([^<]*)<\/span>/g)].map(([, range]) => range)).toEqual([
      "0",
      "1",
      "2–3",
      "4–5",
      "6+",
    ]);
    expect([...legend.matchAll(/bg-heat-(\d)/g)].map(([, level]) => level)).toEqual(["0", "1", "2", "3", "4"]);
    expect(textOf(legend)).toMatch(/accepted a day$/);
  });

  test("picks its layout by its own width, so the heatmap fits whatever holds it", () => {
    expect(rootClasses(figure([]))).toContain("@container");
  });
});
