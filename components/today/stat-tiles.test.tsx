import { describe, expect, test } from "vitest";
import type { TodayStats } from "@/lib/today/load";
import { allClasses, classesAround, renderHtml, textOf } from "@/test/render";
import { TodayStatTiles, TodayStatTilesSkeleton } from "./stat-tiles";

const STATS: TodayStats = {
  rating: { value: 1432, change: 38 },
  streakDays: 6,
  solvedThisWeek: 14,
  lastSyncedAt: "2026-12-25T10:20:00+00:00",
  synced: { rating: true, submissions: true },
  failures: [],
};

/** The <dd> text of the tile labelled `label`. */
function tileValue(html: string, label: string): string {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return textOf(html.match(new RegExp(`<dt[^>]*>${escaped}</dt><dd[^>]*>(.*?)</dd>`))?.[1] ?? "");
}

describe("TodayStatTiles", () => {
  test("shows the rating, streak and week's solves, like the mockup", () => {
    const html = renderHtml(<TodayStatTiles stats={STATS} />);

    expect(tileValue(html, "Codeforces rating")).toBe("1432 , last contest +38");
    expect(tileValue(html, "Streak")).toBe("6 days");
    expect(tileValue(html, "Solved this week")).toBe("14");
  });

  test("draws the rating in its rank colour and the change at 13 px in green", () => {
    const html = renderHtml(<TodayStatTiles stats={STATS} />);

    expect(classesAround(html, "1432")).toEqual(["text-rank-specialist"]);
    expect(html).toMatch(/<span class="text-meta text-ok">.*\+38<\/span>/);
  });

  test("shows a drop in the warning colour, signed with a true minus", () => {
    const html = renderHtml(<TodayStatTiles stats={{ ...STATS, rating: { value: 1493, change: -86 } }} />);

    expect(html).toMatch(/<span class="text-meta text-bad">.*\u221286<\/span>/);
  });

  test("keeps an unchanged rating muted", () => {
    const html = renderHtml(<TodayStatTiles stats={{ ...STATS, rating: { value: 1493, change: 0 } }} />);

    expect(html).toMatch(/<span class="text-meta text-text-muted">.*±0<\/span>/);
  });

  test("says Unrated once the rating has synced with no contests in it", () => {
    const html = renderHtml(<TodayStatTiles stats={{ ...STATS, rating: null }} />);

    expect(tileValue(html, "Codeforces rating")).toBe("Unrated");
  });

  test("shows a dash for anything that hasn't synced yet", () => {
    const html = renderHtml(
      <TodayStatTiles stats={{ ...STATS, rating: null, synced: { rating: false, submissions: false } }} />,
    );

    expect(tileValue(html, "Codeforces rating")).toBe("—");
    expect(tileValue(html, "Streak")).toBe("—");
    expect(tileValue(html, "Solved this week")).toBe("—");
  });

  test("shows dashes when the stats couldn't be read", () => {
    const html = renderHtml(<TodayStatTiles stats={null} />);

    expect(textOf(html)).toBe("Codeforces rating—Streak—Solved this week—");
  });
});

describe("TodayStatTilesSkeleton", () => {
  test("keeps the three labels and pulses where the figures will be", () => {
    const html = renderHtml(<TodayStatTilesSkeleton />);

    expect(textOf(html)).toBe("Codeforces ratingStreakSolved this week");
    expect(allClasses(html).filter((name) => name === "motion-safe:animate-pulse")).toHaveLength(3);
  });
});
