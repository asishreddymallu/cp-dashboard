import { describe, expect, test, vi } from "vitest";
import type { ContestSummary } from "@/lib/contests/load";
import { renderHtml, spokenTextOf, textOf, visibleTextOf } from "@/test/render";
import { ContestBanner } from "./contest-banner";
import { Countdown } from "./countdown";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

// 19:30 IST on Tue 29 Dec 2026.
const NOW = Date.parse("2026-12-29T14:00:00.000Z");
const HOUR = 3_600_000;

function contest(overrides: Partial<ContestSummary> = {}): ContestSummary {
  return {
    contestId: "2301",
    name: "Codeforces Round 1145 (Div. 2)",
    kind: "CF",
    startAt: NOW + HOUR + 42 * 60_000 + 10_000,
    durationS: 7200,
    phase: "BEFORE",
    registered: false,
    takingPart: false,
    ...overrides,
  };
}

describe("ContestBanner", () => {
  test("shows the next round with its start, rules, registration and countdown, in the mockup's words", () => {
    const html = renderHtml(<ContestBanner choice={{ kind: "next", contest: contest() }} now={NOW} />);

    expect(html).toContain('aria-label="Next contest"');
    expect(visibleTextOf(html)).toBe(
      "Next contest · CodeforcesCodeforces Round 1145 (Div. 2)Today, 21:12 IST · Div. 2 · CF rules · 2 h · You aren't registered yetStarts in01:42:10Register on Codeforces",
    );
  });

  test("makes Register on Codeforces the accent button, opening Codeforces' registration page", () => {
    const html = renderHtml(<ContestBanner choice={{ kind: "next", contest: contest() }} now={NOW} />);
    const link = html.match(/<a[^>]*contestRegistration[^>]*>/)?.[0] ?? "";

    expect(link).toContain('href="https://codeforces.com/contestRegistration/2301"');
    expect(link).toContain("bg-accent");
    expect(link).toContain('target="_blank"');
    expect(spokenTextOf(html)).toContain("Register on Codeforces (opens in a new tab)");
  });

  test("steps the button down once you're registered", () => {
    const html = renderHtml(<ContestBanner choice={{ kind: "next", contest: contest({ registered: true }) }} now={NOW} />);
    expect(textOf(html)).toContain("You're registered");
    expect(textOf(html)).toContain("Registered: see it on Codeforces");
    expect(html.match(/<a[^>]*contestRegistration[^>]*>/)?.[0]).not.toContain("bg-accent");
  });

  test("counts down to the end of a running round and opens its contest view", () => {
    const running = contest({ startAt: NOW - HOUR, phase: "CODING", takingPart: true });
    const html = renderHtml(<ContestBanner choice={{ kind: "yours", contest: running }} now={NOW} />);

    expect(html).toContain('aria-label="Running contest"');
    expect(textOf(html)).toContain("Running now · Codeforces");
    expect(textOf(html)).toContain("Ends in01:00:00");
    expect(textOf(html)).not.toContain("registered");
    const link = html.match(/<a[^>]*>Open contest view/)?.[0] ?? "";
    expect(link).toContain('href="/contests/2301"');
    expect(link).toContain("bg-accent");
  });
});

describe("Countdown", () => {
  test("renders with the server's clock, as a timer screen readers don't read every second", () => {
    const html = renderHtml(<Countdown to={NOW + 90_000} serverNow={NOW} />);
    expect(html).toContain('role="timer"');
    expect(textOf(html)).toBe("00:01:30");
  });
});
