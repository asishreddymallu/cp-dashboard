import { describe, expect, test, vi } from "vitest";
import type { PlannerContest } from "@/lib/planner/contests";
import { renderHtml, spokenTextOf, textOf } from "@/test/render";
import { ContestRow } from "./contest-row";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const NOW = Date.parse("2027-01-06T12:00:00+05:30");
const decide = async () => ({ ok: true as const, id: "2091" });
const ROUND: PlannerContest = {
  contestId: "2091",
  name: "Codeforces Round 1001 (Div. 2)",
  startAt: Date.parse("2027-01-09T20:05:00+05:30"),
  durationS: 7200,
  endAt: Date.parse("2027-01-09T22:05:00+05:30"),
  registered: null,
  roundType: "div2",
  decision: "auto",
  decidedAt: null,
  inPlanner: true,
  reason: "Div. 2 rounds are in by default",
};

const render = (contest: PlannerContest) => renderHtml(<ContestRow contest={contest} now={NOW} decide={decide} />);

describe("ContestRow", () => {
  test("shows the round, when it runs in India time, and a Register link until you're registered", () => {
    const html = render(ROUND);

    expect(textOf(html)).toContain("Codeforces Round 1001 (Div. 2)");
    expect(textOf(html)).toContain("Codeforces contest · Sat 9 Jan, 20:05–22:05 · Register");
    expect(html).toContain('href="https://codeforces.com/contestRegistration/2091"');
    expect(html).toMatch(/<a [^>]*target="_blank"[^>]*rel="noreferrer"/);
  });

  test("marks a round you're registered for in words, with a check, not only in colour", () => {
    const html = render({ ...ROUND, registered: true });

    expect(textOf(html)).toContain("Sat 9 Jan, 20:05–22:05 · Registered");
    expect(html).toMatch(/text-ok[^"]*"><svg/);
    expect(html).not.toContain("contestRegistration");
  });

  test("a running round says when it ends, with no Register link", () => {
    const html = render({ ...ROUND, startAt: Date.parse("2027-01-06T11:05:00+05:30"), endAt: Date.parse("2027-01-06T13:05:00+05:30") });

    expect(textOf(html)).toContain("Codeforces contest · Running, ends 13:05");
    expect(html).not.toContain("contestRegistration");
  });

  test("has a Skip button that names the round for screen readers", () => {
    const html = render(ROUND);

    expect(html).toMatch(/<button[^>]*type="button"[^>]*aria-label="Skip Codeforces Round 1001 \(Div. 2\)"[^>]*>Skip<\/button>/);
  });

  test("keeps its CF mark from screen readers, which hear 'Codeforces contest' instead", () => {
    expect(spokenTextOf(render(ROUND)).startsWith("Codeforces Round 1001")).toBe(true);
  });
});
