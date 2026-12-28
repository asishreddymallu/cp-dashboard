import { describe, expect, test } from "vitest";
import type { RecentDraft } from "@/lib/workspace/load";
import { renderHtml, textOf } from "@/test/render";
import { DraftsList, DraftsSkeleton } from "./drafts-list";

const NOW = Date.parse("2026-12-28T07:00:00Z");
const FINAL_BOSS: RecentDraft = {
  problemId: "1985F",
  language: "cpp",
  updatedAt: "2026-12-28T05:00:00Z",
  name: "Final Boss",
  rating: 1500,
};
const UNSYNCED: RecentDraft = {
  problemId: "2400Z",
  language: "python",
  updatedAt: "2026-12-28T06:59:58Z",
  name: null,
  rating: null,
};

function rows(html: string): string[] {
  return [...html.matchAll(/<li[\s\S]*?<\/li>/g)].map((match) => match[0]);
}

describe("DraftsList", () => {
  test("lists each problem as a link to its workspace, with the newest draft's language and age", () => {
    const html = renderHtml(<DraftsList load={{ ok: true, data: [FINAL_BOSS, UNSYNCED] }} now={NOW} />);
    const [first, second] = rows(html);

    expect(first).toContain('href="/problems/1985F"');
    expect(textOf(first ?? "")).toBe("1985FFinal Boss1500C++20 (GCC) · saved 2 h ago");
    expect(textOf(second ?? "")).toBe("2400ZNot synced yetPython 3 · saved just now");
  });

  test("brings the rows in one after another", () => {
    const html = renderHtml(<DraftsList load={{ ok: true, data: [FINAL_BOSS, UNSYNCED] }} now={NOW} />);
    const [first, second] = rows(html);

    expect(first).not.toContain("animation-delay");
    expect(second).toContain("animation-delay:30ms");
    expect(html).toContain("motion-safe:animate-chip-in");
  });

  test("says how drafts start when there are none", () => {
    const html = renderHtml(<DraftsList load={{ ok: true, data: [] }} now={NOW} />);

    expect(textOf(html)).toBe("No drafts yet. Open a problem and start typing: your code saves as you go.");
  });

  test("says why the drafts couldn't be read", () => {
    const html = renderHtml(
      <DraftsList load={{ ok: false, error: "Couldn't read your drafts: permission denied" }} now={NOW} />,
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain('data-icon="cross"');
    expect(textOf(html)).toBe("Couldn't read your drafts: permission denied");
  });
});

describe("DraftsSkeleton", () => {
  test("holds the list's place without being read out", () => {
    const html = renderHtml(<DraftsSkeleton />);

    expect(html).toMatch(/^<div aria-hidden="true"/);
    expect(textOf(html)).toBe("");
  });
});
