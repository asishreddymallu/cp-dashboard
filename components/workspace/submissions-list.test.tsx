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
};
const WRONG: WorkspaceSubmission = { ...ACCEPTED, id: 7, verdict: "WRONG_ANSWER", passedTestCount: 2 };

const list = (submissions: WorkspaceSubmission[]) =>
  renderHtml(<SubmissionsList problemId="1985F" submissions={submissions} />);

describe("SubmissionsList", () => {
  test("lists each submission's verdict as Codeforces words it, with its language, memory and time", () => {
    const rows = [...list([ACCEPTED, WRONG]).matchAll(/<li[\s\S]*?<\/li>/g)].map((match) => visibleTextOf(match[0]));

    expect(rows).toEqual([
      "Accepted 46 msC++20 (GCC 13-64)1024 KB27 Dec 2026, 15:56 ↗",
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
      "AcceptedC++20 (GCC 13-64)27 Dec 2026, 15:56 ↗",
    );
  });

  test("says how submissions get here when there are none", () => {
    expect(textOf(list([]))).toBe(
      "No submissions to this problem yet. Submit from here and the verdict shows below the tests; ones made on Codeforces itself arrive with the next sync.",
    );
  });
});
