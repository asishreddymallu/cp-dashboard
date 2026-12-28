import { describe, expect, test, vi } from "vitest";
import type { WorkspaceStatement } from "@/lib/workspace/load";
import { renderHtml, textOf } from "@/test/render";
import { StatementPane } from "./statement-pane";

// RefreshOnFocus asks for the router; a static render has none.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const URL = "https://codeforces.com/contest/1985/problem/F";

function statementWith(overrides: Partial<WorkspaceStatement>): WorkspaceStatement {
  return {
    title: "F. Final Boss",
    timeLimitMs: 2000,
    memoryLimitMb: 256,
    sections: [],
    samples: [],
    sourceUrl: URL,
    ...overrides,
  };
}

describe("StatementPane", () => {
  test("draws the statement's TeX with KaTeX and keeps its formatting", () => {
    const statement = statementWith({
      sections: [{ kind: "legend", html: "<p>Let $$$n \\le 10^5$$$ be <b>given</b>.</p>" }],
    });

    const html = renderHtml(<StatementPane statement={statement} codeforcesUrl={URL} />);

    expect(html).toContain('class="katex"');
    expect(html).toContain("<b>given</b>");
    expect(html).not.toContain("$$$");
  });

  test("cleans the HTML again before it reaches the page", () => {
    const statement = statementWith({
      sections: [
        {
          kind: "legend",
          html: '<p onclick="steal()">Hi</p><script>steal()</script><img src="https://evil.example/x.png">',
        },
      ],
    });

    const html = renderHtml(<StatementPane statement={statement} codeforcesUrl={URL} />);

    expect(html).toContain("<p>Hi</p>");
    expect(html).not.toMatch(/onclick|<script|evil\.example/);
  });

  test("heads each section with its own title, or with its kind's", () => {
    const statement = statementWith({
      sections: [
        { kind: "legend", html: "<p>Story.</p>" },
        { kind: "input", html: "<p>One line.</p>" },
        { kind: "note", title: "Explanation", html: "<p>Why.</p>" },
      ],
    });

    const html = renderHtml(<StatementPane statement={statement} codeforcesUrl={URL} />);
    const headings = [...html.matchAll(/<h3[^>]*>([^<]*)<\/h3>/g)].map((match) => match[1]);

    expect(headings).toEqual(["Input", "Explanation"]);
  });

  test("shows each sample's input and output, each with a copy button", () => {
    const statement = statementWith({ samples: [{ input: "3\n5 10 20\n", output: "2\n" }] });

    const html = renderHtml(<StatementPane statement={statement} codeforcesUrl={URL} />);

    expect(textOf(html)).toContain("Sample 1");
    expect(html).toContain("3\n5 10 20\n</pre>");
    expect(html).toContain("2\n</pre>");
    expect(textOf(html)).toContain("Copy sample 1 input");
    expect(textOf(html)).toContain("Copy sample 1 output");
  });

  test("links to the problem on Codeforces in a new tab, and says so", () => {
    const html = renderHtml(<StatementPane statement={null} codeforcesUrl={URL} />);
    const link = html.match(/<a[^>]*>/)?.[0] ?? "";

    expect(link).toContain(`href="${URL}"`);
    expect(link).toContain('target="_blank"');
    expect(link).toContain('rel="noopener noreferrer"');
    expect(textOf(html)).toContain("Open on Codeforces ↗ (opens in a new tab)");
  });

  test("says how the statement gets here before it's captured", () => {
    const html = renderHtml(<StatementPane statement={null} codeforcesUrl={URL} />);

    expect(textOf(html)).toContain("This statement isn't here yet.");
    expect(textOf(html)).toContain("capture script");
    expect(textOf(html)).toContain("Custom input");
  });
});
