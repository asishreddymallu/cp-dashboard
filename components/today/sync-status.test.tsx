import { describe, expect, test, vi } from "vitest";
import type { TodayLoad, TodayStats } from "@/lib/today/load";
import { SYNC_NOW_IDLE, type SyncNowState } from "@/lib/today/sync-now";
import { allClasses, classesAround, renderHtml, rootClasses, textOf } from "@/test/render";
import { LastSynced } from "./last-synced";
import { SyncMessage, SyncNowButton, SyncNowForm } from "./sync-now-button";
import { SyncStatus, SyncStatusSkeleton } from "./sync-status";

const RENDERED_AT = Date.parse("2026-12-25T10:30:00.000Z");

const STATS: TodayStats = {
  rating: { value: 1432, change: 38 },
  streakDays: 6,
  solvedThisWeek: 14,
  lastSyncedAt: "2026-12-25T10:26:00+00:00",
  synced: { rating: true, submissions: true },
  failures: [],
};

const action = vi.fn(async (): Promise<SyncNowState> => ({ tone: "ok", message: "Synced", at: 1 }));

function render(load: TodayLoad): string {
  return renderHtml(<SyncStatus load={load} renderedAt={RENDERED_AT} action={action} />);
}

/** Class names on the status region that holds the last result. */
function statusClasses(html: string): string[] {
  return html.match(/<p role="status" class="([^"]*)"/)?.[1].split(" ") ?? [];
}

describe("SyncStatus", () => {
  test("says when the data last synced, beside Sync now", () => {
    const html = render({ ok: true, stats: STATS });

    expect(html).toMatch(/^<section aria-label="Codeforces sync"/);
    // "Syncing…" waits in the button, hidden, to crossfade in.
    expect(textOf(html)).toBe("Last synced 4 min agoSync nowSyncing…");
    expect(html).toMatch(/<button type="submit"[^>]*>.*Sync now.*<\/button>/);
    expect(html).not.toContain("<ul");
  });

  test("sits under the tiles from lg up, where they are on the right, with the result at its free end", () => {
    const html = render({ ok: true, stats: STATS });
    const row = html.match(/<form[^>]*class="([^"]*)"/)?.[1].split(" ") ?? [];

    expect(row).toContain("lg:justify-end");
    expect(row.some((name) => name.startsWith("md:"))).toBe(false);
    expect(statusClasses(html)).toContain("lg:order-first");
  });

  test("starts the failure reasons on the page's left edge, like the title", () => {
    const html = render({ ok: true, stats: { ...STATS, failures: [{ resource: "rating", error: "down" }] } });

    expect(rootClasses(html)).toEqual(["flex", "flex-col", "gap-2"]);
  });

  test("lists each failed part of the sync with its reason, as icon and words", () => {
    const html = render({
      ok: true,
      stats: {
        ...STATS,
        failures: [
          { resource: "contests", error: "Codeforces contest.list: Internal error" },
          { resource: "problemset", error: "Codeforces problemset.problems: no reply within 15 s" },
        ],
      },
    });

    expect(textOf(html)).toContain("Contest list didn't sync: Codeforces contest.list: Internal error");
    expect(textOf(html)).toContain(
      "Problemset didn't sync: Codeforces problemset.problems: no reply within 15 s",
    );
    expect(html.match(/data-icon="cross"/g)).toHaveLength(2);
    expect(allClasses(html)).toContain("text-bad");
  });

  test("shows why the stats couldn't be read, and still offers Sync now", () => {
    const html = render({ ok: false, error: "Couldn't read the Codeforces stats: timeout" });

    expect(textOf(html)).toBe("Sync nowSyncing…Couldn't read the Codeforces stats: timeout");
    expect(html).toContain('data-icon="cross"');
  });
});

describe("LastSynced", () => {
  test("first renders with the server's clock, so it matches the HTML", () => {
    const html = renderHtml(<LastSynced lastSyncedAt={null} renderedAt={RENDERED_AT} />);

    expect(html).toBe('<p class="text-meta text-text-muted">Not synced yet</p>');
  });

  test("shows the full time in India on hover", () => {
    const html = renderHtml(<LastSynced lastSyncedAt={STATS.lastSyncedAt} renderedAt={RENDERED_AT} />);

    expect(html).toBe('<p class="text-meta text-text-muted" title="25 Dec 2026, 15:56 IST">Last synced 4 min ago</p>');
  });
});

describe("SyncNowButton", () => {
  test("starts with nothing to report in its status region", () => {
    const html = renderHtml(<SyncNowButton action={action} />);

    expect(html).toMatch(/<p role="status" class="[^"]*"><\/p>/);
    expect(html).toMatch(/<button[^>]*aria-disabled="false"/);
    expect(html).not.toMatch(/<button[^>]*\sdisabled=/);
  });

  test("is a 40 px secondary button that keeps to one line", () => {
    const html = renderHtml(<SyncNowButton action={action} />);
    const button = html.match(/<button[^>]*class="([^"]*)"/)?.[1].split(" ") ?? [];

    expect(button).toEqual(
      expect.arrayContaining(["h-10", "rounded-control", "border", "border-border-strong", "whitespace-nowrap"]),
    );
  });
});

describe("SyncNowForm", () => {
  const run = () => {};
  const SYNCED: SyncNowState = { tone: "ok", message: "Synced", at: 1 };

  test("keeps keyboard focus while syncing: the button says it's busy instead of being disabled", () => {
    const html = renderHtml(<SyncNowForm state={SYNCED} pending run={run} />);

    expect(html).toMatch(/<button[^>]*aria-disabled="true"/);
    expect(html).not.toMatch(/<button[^>]*\sdisabled=/);
  });

  test("crossfades its label, keeping both in one place so the button never changes width", () => {
    const idle = renderHtml(<SyncNowForm state={SYNC_NOW_IDLE} pending={false} run={run} />);
    const busy = renderHtml(<SyncNowForm state={SYNC_NOW_IDLE} pending run={run} />);

    expect(classesAround(idle, "Sync now")).toEqual(
      expect.arrayContaining(["col-start-1", "row-start-1", "opacity-100"]),
    );
    expect(classesAround(idle, "Syncing…")).toEqual(
      expect.arrayContaining(["col-start-1", "row-start-1", "opacity-0", "blur-[2px]"]),
    );
    expect(classesAround(busy, "Sync now")).toContain("opacity-0");
    expect(classesAround(busy, "Syncing…")).toContain("opacity-100");
    // Only the label on show is read out.
    expect(idle).toMatch(/aria-hidden="true"[^>]*>Syncing…</);
    expect(busy).toMatch(/aria-hidden="true"[^>]*>Sync now</);
  });

  test("fades the last result out while a new sync runs, quicker than it came in", () => {
    const shown = renderHtml(<SyncNowForm state={SYNCED} pending={false} run={run} />);
    const fading = renderHtml(<SyncNowForm state={SYNCED} pending run={run} />);

    expect(statusClasses(shown)).toEqual(expect.arrayContaining(["opacity-100", "duration-180", "ease-out"]));
    expect(statusClasses(fading)).toEqual(expect.arrayContaining(["opacity-0", "duration-150", "ease-in"]));
    expect(textOf(fading)).toContain("Synced");
  });
});

describe("SyncMessage", () => {
  function message(state: SyncNowState): string {
    return renderHtml(<SyncMessage state={state} />);
  }

  test("says nothing before the first run", () => {
    expect(message({ tone: "idle", message: "", at: 0 })).toBe("");
  });

  test("confirms a sync in green with a check that draws itself", () => {
    const html = message({ tone: "ok", message: "Synced", at: 1 });

    expect(textOf(html)).toBe("Synced");
    expect(allClasses(html)).toEqual(expect.arrayContaining(["text-ok", "motion-safe:animate-chip-in"]));
    expect(html).toContain('data-icon="check"');
    expect(html).toContain("motion-safe:animate-check-reveal");
  });

  test("marks a failure with a cross as well as red, for anyone who can't see red", () => {
    const html = message({ tone: "bad", message: "Contest list didn't sync", at: 2 });

    expect(textOf(html)).toBe("Contest list didn't sync");
    expect(allClasses(html)).toContain("text-bad");
    expect(html).toContain('data-icon="cross"');
  });

  test("gives a busy sync plain muted words, neither success nor failure", () => {
    const html = message({ tone: "muted", message: "A sync is already running. Try again in a minute.", at: 3 });

    expect(textOf(html)).toBe("A sync is already running. Try again in a minute.");
    expect(allClasses(html)).toContain("text-text-muted");
    expect(html).not.toContain("data-icon");
  });
});

describe("SyncStatusSkeleton", () => {
  test("holds the row's place without announcing anything", () => {
    const html = renderHtml(<SyncStatusSkeleton />);

    expect(html).toMatch(/^<div aria-hidden="true"/);
    expect(allClasses(html)).toContain("motion-safe:animate-pulse");
  });
});
