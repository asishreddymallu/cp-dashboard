import { describe, expect, test } from "vitest";
import type { WorkspaceSubmission } from "@/lib/workspace/load";
import { renderHtml, spokenTextOf, textOf, visibleTextOf } from "@/test/render";
import { SubmissionsList } from "./submissions-list";

const ACCEPTED: WorkspaceSubmission = {
  id: 8,
  verdict: "OK",
  language: "C++20 (GCC 13-64)",
  submittedAt: "2026-12-27T10:26:00+00:00",
  timeMs: 46,
  memoryKb: 1024,
  passedTestCount: 12,
  solution: null,
};
const COMMIT = "https://github.com/someone/cp-solutions/commit/0123456789abcdef0123456789abcdef01234567";
const WRONG: WorkspaceSubmission = { ...ACCEPTED, id: 7, verdict: "WRONG_ANSWER", passedTestCount: 2 };

const list = (submissions: WorkspaceSubmission[]) =>
  renderHtml(<SubmissionsList problemId="1985F" submissions={submissions} />);

describe("SubmissionsList", () => {
  test("lists each submission's verdict as Codeforces words it, with its language, memory and time", () => {
    const rows = [...list([ACCEPTED, WRONG]).matchAll(/<li[\s\S]*?<\/li>/g)].map((match) => visibleTextOf(match[0]));

    expect(rows).toEqual([
      "Accepted 46 msC++20 (GCC 13-64)1024 KB—27 Dec 2026, 15:56 ↗",
      "Wrong answer on test 3 46 msC++20 (GCC 13-64)1024 KB27 Dec 2026, 15:56 ↗",
    ]);
  });

  test("links each submission's time to its page on Codeforces, in a new tab", () => {
    const html = list([ACCEPTED]);
    const link = html.match(/<a[^>]*>/)?.[0] ?? "";

    expect(link).toContain('href="https://codeforces.com/contest/1985/submission/8"');
    expect(link).toContain('target="_blank"');
    expect(link).toContain('rel="noopener noreferrer"');
    expect(spokenTextOf(html)).toContain("27 Dec 2026, 15:56, submission 8 on Codeforces (opens in a new tab)");
  });

  test("marks the time with its exact moment for machines", () => {
    expect(list([ACCEPTED])).toContain('<time dateTime="2026-12-27T10:26:00+00:00"');
  });

  test("leaves out what Codeforces didn't report", () => {
    expect(visibleTextOf(list([{ ...ACCEPTED, timeMs: null, memoryKb: null }]))).toBe(
      "AcceptedC++20 (GCC 13-64)—27 Dec 2026, 15:56 ↗",
    );
  });

  test("links an Accepted saved to GitHub to its commit, in a new tab", () => {
    const html = list([{ ...ACCEPTED, solution: { status: "committed", url: COMMIT } }]);
    const link = html.match(/<a[^>]*>/g)?.find((tag) => tag.includes("github.com")) ?? "";

    expect(link).toContain(`href="${COMMIT}"`);
    expect(link).toContain('target="_blank"');
    expect(visibleTextOf(html)).toContain("1024 KBGitHub ↗");
    expect(spokenTextOf(html)).toContain("GitHub, its code in your solutions repo (opens in a new tab)");
  });

  test("says when an Accepted's code is waiting to go to GitHub", () => {
    const html = list([{ ...ACCEPTED, solution: { status: "pending", url: null } }]);
    expect(visibleTextOf(html)).toContain("1024 KBNot on GitHub yet");
  });

  test("says an Accepted made outside the dashboard has no code to save", () => {
    const html = list([ACCEPTED]);
    expect(spokenTextOf(html)).toContain("No code saved: it wasn't submitted from the dashboard");
    expect(spokenTextOf(html)).not.toContain("—");
  });

  test("leaves the GitHub cell out of rejected submissions and skipped solutions", () => {
    const html = list([WRONG, { ...ACCEPTED, solution: { status: "skipped", url: null } }]);
    expect(visibleTextOf(html)).not.toMatch(/GitHub|—/);
  });

  test("says how submissions get here when there are none", () => {
    expect(textOf(list([]))).toBe(
      "No submissions to this problem yet. Submit from here and the verdict shows below the tests; ones made on Codeforces itself arrive with the next sync.",
    );
  });
});
