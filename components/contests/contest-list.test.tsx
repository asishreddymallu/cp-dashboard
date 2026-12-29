import { describe, expect, test } from "vitest";
import type { ContestSummary } from "@/lib/contests/load";
import { renderHtml, spokenTextOf, textOf, visibleTextOf } from "@/test/render";
import { ContestRows, ContestRowsSkeleton, UpcomingCard } from "./contest-list";

const NOW = Date.parse("2026-12-29T14:00:00.000Z");
const HOUR = 3_600_000;

function contest(id: string, startAt: number, overrides: Partial<ContestSummary> = {}): ContestSummary {
  return {
    contestId: id,
    name: `Codeforces Round ${id} (Div. 2)`,
    kind: "CF",
    startAt,
    durationS: 7200,
    phase: "BEFORE",
    registered: null,
    takingPart: false,
    ...overrides,
  };
}

const rows = (html: string) => [...html.matchAll(/<li[\s\S]*?<\/li>/g)].map((match) => match[0]);

describe("ContestRows", () => {
  test("lists each round with its rules and length, its start in India, and Register", () => {
    const [first] = rows(renderHtml(<ContestRows contests={[contest("2306", NOW + 24 * HOUR + 35 * 60_000)]} now={NOW} />));

    expect(visibleTextOf(first ?? "")).toBe("CFCodeforces Round 2306 (Div. 2)Div. 2 · CF rules · 2 hTomorrow, 20:05Register");
    expect(first).toContain('href="https://codeforces.com/contestRegistration/2306"');
    expect(spokenTextOf(first ?? "")).toContain("Register for Codeforces Round 2306 (Div. 2) on Codeforces (opens in a new tab)");
  });

  test("says you're registered instead of offering to register", () => {
    const [first] = rows(renderHtml(<ContestRows contests={[contest("1", NOW + HOUR, { registered: true })]} now={NOW} />));
    expect(textOf(first ?? "")).toContain("· registered");
    expect(first).not.toContain("contestRegistration");
  });

  test("opens a running round's contest view", () => {
    const [first] = rows(renderHtml(<ContestRows contests={[contest("1", NOW - HOUR)]} now={NOW} />));
    expect(textOf(first ?? "")).toContain("Running");
    expect(first).toContain('href="/contests/1"');
  });

  test("brings the rows in one after another", () => {
    const html = renderHtml(<ContestRows contests={[contest("1", NOW + HOUR), contest("2", NOW + 2 * HOUR)]} now={NOW} />);
    const [first, second] = rows(html);
    expect(first).not.toContain("animation-delay");
    expect(second).toContain("animation-delay:30ms");
  });
});

describe("UpcomingCard", () => {
  test("shows five rounds and a way to the rest", () => {
    const contests = Array.from({ length: 7 }, (_, index) => contest(String(index + 1), NOW + (index + 1) * HOUR));
    const html = renderHtml(<UpcomingCard load={{ ok: true, contests }} now={NOW} />);

    expect(rows(html)).toHaveLength(5);
    expect(html).toMatch(/<a[^>]*href="\/contests"[^>]*>All 7 contests<\/a>/);
  });

  test("says when there's nothing in the next two weeks, or why it couldn't read them", () => {
    expect(textOf(renderHtml(<UpcomingCard load={{ ok: true, contests: [] }} now={NOW} />))).toContain(
      "No Codeforces rounds in the next two weeks.",
    );
    const failed = renderHtml(<UpcomingCard load={{ ok: false, error: "Couldn't read the contests: timeout" }} now={NOW} />);
    expect(failed).toContain('role="alert"');
    expect(textOf(failed)).toContain("Couldn't read the contests: timeout");
  });

  test("holds its place with a skeleton the screen reader skips", () => {
    const html = renderHtml(<ContestRowsSkeleton />);
    expect(html).toContain('aria-hidden="true"');
    expect(textOf(html)).toBe("");
  });
});
