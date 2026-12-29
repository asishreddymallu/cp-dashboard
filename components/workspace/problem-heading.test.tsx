import { describe, expect, test, vi } from "vitest";
import { renderHtml, textOf } from "@/test/render";
import { ProblemHeading } from "./problem-heading";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const PROBLEM = {
  problemId: "1985F",
  name: "Final Boss",
  rating: 1500,
  tags: ["binary search", "math"],
  url: "https://codeforces.com/contest/1985/problem/F",
};
const STATEMENT = {
  title: "F. Final Boss",
  timeLimitMs: 2000,
  memoryLimitMb: 256,
  sections: [],
  samples: [],
  sourceUrl: "https://codeforces.com/contest/1985/problem/F",
};

/** The text of the first `tag` element. */
function textIn(html: string, tag: string): string {
  return textOf(html.match(new RegExp(`<${tag}[^>]*>[\\s\\S]*?</${tag}>`))?.[0] ?? "");
}

describe("ProblemHeading", () => {
  test("shows the id, name and rating chip, then the tags and limits", () => {
    const html = renderHtml(<ProblemHeading problemId="1985F" problem={PROBLEM} statement={STATEMENT} />);

    expect(textIn(html, "h1")).toBe("1985FFinal Boss");
    expect(html).toContain('title="Specialist"');
    expect(textIn(html, "p")).toBe("binary search · math · 2 s · 256 MB");
  });

  test("says when the problem is in the upsolve queue", () => {
    const html = renderHtml(
      <ProblemHeading problemId="1985F" problem={PROBLEM} statement={STATEMENT} inUpsolveQueue />,
    );

    expect(textIn(html, "p")).toBe("binary search · math · 2 s · 256 MB · in your upsolve queue");
  });

  test("says how long the problem's round has left while it runs", () => {
    const now = Date.parse("2026-12-29T15:00:00.000Z");
    const html = renderHtml(
      <ProblemHeading
        problemId="1985F"
        problem={PROBLEM}
        statement={STATEMENT}
        round={{ round: { name: "Good Bye 2026", endAt: now + 3_600_000 + 23_000 }, serverNow: now }}
      />,
    );

    expect(textOf(html)).toContain("Good Bye 2026 · 01:00:23 left");
    expect(html).toContain('role="timer"');
  });

  test("takes the name from the captured statement before a sync brings the problem in", () => {
    const html = renderHtml(<ProblemHeading problemId="1985F" problem={null} statement={STATEMENT} />);

    expect(textIn(html, "h1")).toBe("1985FFinal Boss");
    expect(html).not.toContain("title=");
    expect(textIn(html, "p")).toBe("2 s · 256 MB");
  });

  test("shows just the id while nothing else is known", () => {
    const html = renderHtml(<ProblemHeading problemId="2400Z" problem={null} statement={null} />);

    expect(textOf(html)).toBe("2400Z");
    expect(html).not.toContain("<p");
  });
});
