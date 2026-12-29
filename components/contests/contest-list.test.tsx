import { describe, expect, test, vi } from "vitest";
import type { ContestSummary } from "@/lib/contests/load";
import { renderHtml, spokenTextOf, textOf, visibleTextOf } from "@/test/render";
import { ContestRows, ContestRowsSkeleton, UpcomingCard } from "./contest-list";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

// 19:30 IST on Tue 29 Dec 2026.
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
  test("lists each round with its start in India first, then its rules and length, and Register", () => {
    const [first] = rows(renderHtml(<ContestRows contests={[contest("2306", NOW + 24 * HOUR + 35 * 60_000)]} now={NOW} />));

    expect(visibleTextOf(first ?? "")).toBe(
      "CFCodeforces Round 2306 (Div. 2)Tomorrow, 20:05 IST · Div. 2 · CF rules · 2 hRegister",
    );
    expect(first).toContain('href="https://codeforces.com/contestRegistration/2306"');
    expect(spokenTextOf(first ?? "")).toContain("Register for Codeforces Round 2306 (Div. 2) on Codeforces (opens in a new tab)");
  });

  test("counts down to a round starting within 24 hours, in the same line as its start", () => {
    const soon = contest("2306", NOW + HOUR + 42 * 60_000 + 10_000);
    const [first] = rows(renderHtml(<ContestRows contests={[soon]} now={NOW} />));

    expect(visibleTextOf(first ?? "")).toBe(
      "CFCodeforces Round 2306 (Div. 2)Today, 21:12 IST · starts in 01:42:10 · Div. 2 · CF rules · 2 hRegister",
    );
    expect(first).toContain('role="timer"');
  });

  test("leaves the countdown out for a round more than 24 hours away", () => {
    const [first] = rows(renderHtml(<ContestRows contests={[contest("1", NOW + 24 * HOUR + 1)]} now={NOW} />));

    expect(textOf(first ?? "")).not.toContain("starts in");
    expect(first).not.toContain('role="timer"');
  });

  test("never hides the start behind a breakpoint, and lets a long name wrap instead of cutting it off", () => {
    const long = contest("2309", NOW + 3 * HOUR, {
      name: "Codeforces Round 1147 (Div. 1 + Div. 2, based on Technocup 2027 Final)",
    });
    const [first] = rows(renderHtml(<ContestRows contests={[long]} now={NOW} />));

    expect(first).not.toMatch(/class="[^"]*(?:^|\s)(?:hidden|truncate|sm:hidden|sm:inline)(?:\s|")/);
    expect(first).toMatch(/<span class="[^"]*break-words[^"]*">Codeforces Round 1147/);
    expect(textOf(first ?? "")).toContain("Today, 22:30 IST");
  });

  test("says you're registered instead of offering to register, the start and countdown still showing", () => {
    const [first] = rows(renderHtml(<ContestRows contests={[contest("1", NOW + HOUR, { registered: true })]} now={NOW} />));

    expect(visibleTextOf(first ?? "")).toBe(
      "CFCodeforces Round 1 (Div. 2)Today, 20:30 IST · starts in 01:00:00 · Div. 2 · CF rules · 2 h · registered",
    );
    expect(first).not.toContain("contestRegistration");
  });

  test("opens a running round's contest view, with how long it has left", () => {
    const [first] = rows(renderHtml(<ContestRows contests={[contest("1", NOW - HOUR)]} now={NOW} />));

    expect(visibleTextOf(first ?? "")).toBe(
      "CFCodeforces Round 1 (Div. 2)Running now · ends in 01:00:00 · Div. 2 · CF rules · 2 hOpen",
    );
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
