import { describe, expect, test } from "vitest";
import type { UpsolveItem } from "@/lib/upsolve/load";
import { renderHtml, spokenTextOf, textOf, visibleTextOf } from "@/test/render";
import { UpsolveCard, UpsolveSkeleton } from "./upsolve-card";
import { stillHidden } from "./upsolve-queue";

const NOW = Date.parse("2026-12-29T10:00:00.000Z");
const DAY = 86_400_000;
const ok = async () => ({ ok: true as const });

function item(n: number, overrides: Partial<UpsolveItem> = {}): UpsolveItem {
  return {
    problemId: `22${String(n).padStart(2, "0")}A`,
    name: `Problem ${n}`,
    rating: 1200,
    wrongAttempts: 2,
    lastVerdict: "WRONG_ANSWER",
    lastAttemptAt: new Date(NOW - n * DAY).toISOString(),
    source: "practice",
    contestName: null,
    ...overrides,
  };
}

const card = (items: UpsolveItem[]) =>
  renderHtml(<UpsolveCard load={{ ok: true, items }} now={NOW} dismiss={ok} restore={ok} />);

function rows(html: string): string[] {
  return [...html.matchAll(/<li[\s\S]*?<\/li>/g)].map((match) => match[0]);
}

describe("UpsolveCard", () => {
  test("names the round a problem came from, and one opened but never submitted", () => {
    const html = card([
      item(2, { source: "contest", contestName: "Hello 2027", wrongAttempts: 0, lastVerdict: null }),
    ]);

    expect(textOf(html)).toContain("Hello 2027 · 2 days ago · not submitted");
  });

  test("lists each problem with when it was tried, its rating, Solve and Dismiss", () => {
    const html = card([item(3), item(8, { wrongAttempts: 1, lastVerdict: "TIME_LIMIT_EXCEEDED", rating: null })]);
    const [first, second] = rows(html);

    expect(visibleTextOf(first ?? "")).toBe("2203AProblem 312003 days ago · 2 wrong attempts1200Solve");
    expect(visibleTextOf(second ?? "")).toBe("2208AProblem 88 days ago · time limit exceededSolve");
    expect(first).toContain('href="/problems/2203A"');
    expect(spokenTextOf(first ?? "")).toContain("Solve 2203A");
    expect(first).toContain('aria-label="Dismiss 2203A from the upsolve queue"');
  });

  test("heads the card with its title, the count and what it holds", () => {
    const html = card([item(1), item(2)]);
    expect(textOf(html.match(/<header[\s\S]*?<\/header>/)?.[0] ?? "")).toBe("Upsolve queue 2Tried, not solved yet");
  });

  test("shows seven, and the rest behind Show all", () => {
    const html = card(Array.from({ length: 9 }, (_, index) => item(index + 1)));

    expect(rows(html)).toHaveLength(7);
    expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*>Show all 9<\/button>/);
  });

  test("has no Show all for seven or fewer", () => {
    const html = card(Array.from({ length: 7 }, (_, index) => item(index + 1)));
    expect(rows(html)).toHaveLength(7);
    expect(html).not.toContain("Show all");
  });

  test("brings the rows in one after another", () => {
    const [first, second, third] = rows(card([item(1), item(2), item(3)]));
    expect(first).not.toContain("animation-delay");
    expect(second).toContain("animation-delay:30ms");
    expect(third).toContain("animation-delay:60ms");
  });

  test("says what lands here when nothing does", () => {
    expect(textOf(card([]))).toContain(
      "Nothing to upsolve. A problem you try and don't solve waits here for 60 days, or until you solve it.",
    );
  });

  test("says why when the queue couldn't be read", () => {
    const html = renderHtml(
      <UpsolveCard load={{ ok: false, error: "Couldn't read the upsolve queue: timeout" }} now={NOW} dismiss={ok} restore={ok} />,
    );
    expect(html).toContain('role="alert"');
    expect(textOf(html)).toContain("Couldn't read the upsolve queue: timeout");
  });

  test("holds its place with a skeleton the screen reader skips", () => {
    const html = renderHtml(<UpsolveSkeleton />);
    expect(html).toContain('aria-hidden="true"');
    expect(textOf(html)).toBe("Upsolve queueTried, not solved yet");
  });
});

describe("UpsolveQueue's markup", () => {
  test("keeps its live region in the page even while it's empty, so what's put in it is heard", () => {
    const html = card([item(1)]);
    expect(html).toContain('<div role="status"></div>');
  });

  test("never disables Dismiss, which would drop keyboard focus to the page", () => {
    const html = card([item(1)]);
    const dismiss = html.match(/<button[^>]*aria-label="Dismiss[^>]*>/)?.[0] ?? "";
    expect(dismiss).not.toMatch(/\sdisabled/);
    expect(dismiss).toContain('data-dismiss="2201A"');
  });

  test("lines Show all up with the card's other text, and lets Solve give when pressed", () => {
    const html = card(Array.from({ length: 8 }, (_, index) => item(index + 1)));
    expect(html.match(/<button[^>]*aria-expanded[^>]*>/)?.[0]).toContain("-ml-2");
    expect(html.match(/<a[^>]*data-solve="2201A"[^>]*>/)?.[0]).toContain("active:scale-[0.97]");
  });
});

describe("stillHidden", () => {
  test("shows a dismissed problem the server lists again, keeping only dismissals under way or open to Undo", () => {
    const hidden = new Set(["2201A", "2202A", "2203A"]);
    expect([...stillHidden(hidden, new Set(["2202A"]), "2203A")].sort()).toEqual(["2202A", "2203A"]);
    expect([...stillHidden(hidden, new Set(), null)]).toEqual([]);
  });
});
