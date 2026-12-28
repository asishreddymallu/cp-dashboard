import { describe, expect, test } from "vitest";
import type { WorkspaceSubmission } from "@/lib/workspace/load";
import { renderHtml, textOf } from "@/test/render";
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

describe("SubmissionsList", () => {
  test("lists each submission's verdict as Codeforces words it, with its language, memory and time", () => {
    const html = renderHtml(<SubmissionsList submissions={[ACCEPTED, WRONG]} />);
    const rows = [...html.matchAll(/<li[\s\S]*?<\/li>/g)].map((match) => textOf(match[0]));

    expect(rows).toEqual([
      "Accepted 46 msC++20 (GCC 13-64)1024 KB27 Dec 2026, 15:56",
      "Wrong answer on test 3 46 msC++20 (GCC 13-64)1024 KB27 Dec 2026, 15:56",
    ]);
  });

  test("marks the time with its exact moment for machines", () => {
    const html = renderHtml(<SubmissionsList submissions={[ACCEPTED]} />);

    expect(html).toContain('<time dateTime="2026-12-27T10:26:00+00:00"');
  });

  test("leaves out what Codeforces didn't report", () => {
    const html = renderHtml(<SubmissionsList submissions={[{ ...ACCEPTED, timeMs: null, memoryKb: null }]} />);

    expect(textOf(html)).toBe("AcceptedC++20 (GCC 13-64)27 Dec 2026, 15:56");
  });

  test("says how submissions get here when there are none", () => {
    const html = renderHtml(<SubmissionsList submissions={[]} />);

    expect(textOf(html)).toBe(
      "No submissions to this problem yet. After you submit on Codeforces, the next sync brings them here.",
    );
  });
});
