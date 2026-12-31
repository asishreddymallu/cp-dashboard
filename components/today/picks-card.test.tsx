import { describe, expect, test, vi } from "vitest";
import type { PicksLoad, TodayPick } from "@/lib/picks/service";
import { renderHtml, spokenTextOf, textOf, visibleTextOf } from "@/test/render";
import { PicksCard, PicksSkeleton } from "./picks-card";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const ok = async () => ({ ok: true as const });
const actions = { skip: ok, hide: ok, restore: ok };

function pick(slot: number, overrides: Partial<TodayPick> = {}): TodayPick {
  return {
    slot,
    kind: slot === 4 ? "stretch" : "weak",
    attempt: 1,
    problemId: `${1980 + slot}F`,
    name: `Problem ${slot}`,
    rating: 1500 + slot * 100,
    tags: ["dp"],
    tag: "dp",
    reason: `dp at 1500: your weakest cell (${slot} of 5 solved)`,
    state: "shown",
    done: false,
    ...overrides,
  };
}

const loaded = (picks: TodayPick[]): PicksLoad => ({ ok: true, data: { day: "2026-12-31", picks } });
const render = (load: PicksLoad) => renderHtml(<PicksCard load={load} actions={actions} />);
const rows = (html: string) => [...html.matchAll(/<li class="border-b[\s\S]*?<\/li>/g)].map((match) => match[0]);

describe("PicksCard", () => {
  test("lists each pick with its id, name, rating chip and why, as a link into the workspace", () => {
    const html = render(loaded([pick(1), pick(2), pick(3), pick(4)]));
    const [first] = rows(html);

    expect(rows(html)).toHaveLength(4);
    expect(first).toContain('href="/problems/1981F"');
    expect(visibleTextOf(first ?? "")).toContain("1981F Problem 11600dp at 1500: your weakest cell (1 of 5 solved)");
    expect(first).toContain('title="Expert"');
    expect(textOf(html)).toContain("0 of 4 done");
  });

  test("labels the stretch pick, and only that one", () => {
    const html = render(loaded([pick(1), pick(2), pick(3), pick(4)]));
    const all = rows(html);

    expect(textOf(all[3] ?? "")).toContain("Stretchdp at");
    expect(all.slice(0, 3).some((row) => row.includes("Stretch"))).toBe(false);
  });

  test("gives each pick that isn't done Skip and Not today, telling a screen reader which problem they're for", () => {
    const html = render(loaded([pick(1), pick(2)]));
    const [first] = rows(html);

    expect(first).toMatch(/<button[^>]*>Skip<span class="sr-only"> 1981F: swap it for another problem<\/span><\/button>/);
    expect(first).toMatch(/<button[^>]*>Not today<span class="sr-only"> for 1981F<\/span><\/button>/);
    expect(spokenTextOf(first ?? "")).toContain("Skip 1981F: swap it for another problem");
  });

  test("marks a pick you've solved done, with a word, and takes its buttons away", () => {
    const html = render(loaded([pick(1, { done: true }), pick(2)]));
    const [done, open] = rows(html);

    expect(textOf(done ?? "")).toContain("Solved");
    expect(done).not.toContain("<button");
    expect(open).toContain("<button");
    expect(textOf(html)).toContain("1 of 2 done");
  });

  test("says when all are done, and points at Problems for more", () => {
    const html = render(loaded([pick(1, { done: true }), pick(2, { done: true })]));

    expect(textOf(html)).toContain("2 of 2 done");
    expect(html).toMatch(/<a[^>]*href="\/problems"[^>]*>All done: find more in Problems<\/a>/);
  });

  test("shows a pick hidden with Not today as hidden, with a way to put it back and no link into the workspace", () => {
    const html = render(loaded([pick(1, { state: "not_today" }), pick(2)]));
    const [hidden] = rows(html);

    expect(textOf(hidden ?? "")).toContain("1981F hidden for today");
    expect(hidden).toMatch(/<button[^>]*>Put back/);
    expect(hidden).not.toContain("href=");
    expect(hidden).not.toContain(">Skip<");
    expect(textOf(html)).toContain("0 of 1 done");
  });

  test("says when nothing fits, and why it couldn't read them", () => {
    expect(textOf(render(loaded([])))).toContain("Nothing fits today");
    const failed = render({ ok: false, error: "Couldn't read today's picks: timeout" });

    expect(failed).toContain('role="alert"');
    expect(textOf(failed)).toContain("Couldn't read today's picks: timeout");
  });

  test("keeps a live region for a failed change, empty until one fails", () => {
    expect(render(loaded([pick(1)]))).toContain('<div role="status"></div>');
  });

  test("holds its place with a skeleton the screen reader skips", () => {
    const html = renderHtml(<PicksSkeleton />);

    expect(html).toContain('aria-hidden="true"');
    expect(textOf(html)).toBe("Today's picks");
  });
});
