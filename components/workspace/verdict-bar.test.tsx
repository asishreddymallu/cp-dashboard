import { isValidElement, type ReactNode } from "react";
import { describe, expect, test } from "vitest";
import type { WatchedSubmission } from "@/lib/codeforces/watch-protocol";
import {
  applyReply,
  applySolutionReply,
  refuseOrNote,
  refuseSubmit,
  startSaving,
  startWatch,
  stopChecking,
  type WatchState,
} from "@/lib/workspace/verdict-watch";
import { renderHtml, spokenTextOf, visibleTextOf } from "@/test/render";
import { VerdictBar } from "./verdict-bar";

const noop = () => {};
const PRESS = Date.parse("2026-12-28T10:00:00.000Z");
const ID = 403486270;

function seen(overrides: Partial<WatchedSubmission> = {}): WatchedSubmission {
  return {
    id: ID,
    verdict: "TESTING",
    passedTestCount: 3,
    timeMs: 46,
    memoryKb: 3240,
    url: `https://codeforces.com/contest/2305/submission/${ID}`,
    pretests: false,
    ...overrides,
  };
}

function watching(submission: WatchedSubmission | null = null, saved = false): WatchState {
  return applyReply(
    startWatch("2305C", PRESS, "copied", true),
    { ok: true, handle: "Asish_Uchiha", since: PRESS / 1000 - 5, submission, saved },
    PRESS + 500,
  );
}

const bar = (watch: WatchState | null) => renderHtml(<VerdictBar watch={watch} onCheckAgain={noop} />);

/** The opening tag of the accent layer the pending bar fades in and out. */
const accentLayer = (html: string) => html.match(/<div[^>]*bg-accent-bg[^>]*>/)?.[0] ?? "";
/** The opening tag of the spinner's layer. */
const spinnerLayer = (html: string) => html.match(/<span[^>]*text-accent[^>]*>(?=<svg)/)?.[0] ?? "";

describe("VerdictBar", () => {
  test("shows nothing before the first Submit, but keeps its live region ready", () => {
    const html = bar(null);

    expect(html).toContain('role="status"');
    expect(visibleTextOf(html)).toBe("");
  });

  test("waits on the accent bar with its spinner, in the mockup's words", () => {
    const html = bar(watching());

    expect(accentLayer(html)).toContain("opacity-100");
    expect(html).toContain('data-icon="spinner"');
    expect(visibleTextOf(html)).toContain("Waiting for verdict");
    expect(visibleTextOf(html)).toContain(
      "Code copied and the Codeforces submit page opened in a new tab. Paste, submit, and the verdict appears here.",
    );
    expect(visibleTextOf(html)).toContain("Watching Asish_Uchiha on Codeforces");
  });

  test("rises into place from 0.97, and blurs changing words in, when motion is allowed", () => {
    const html = bar(watching());

    expect(html).toContain("motion-safe:animate-bar-in");
    expect(html).toContain("origin-bottom");
    expect(html).toContain("motion-safe:animate-text-in");
  });

  test("names the test being run and links to the submission, in a new tab", () => {
    const html = bar(watching(seen()));
    const link = html.match(/<a[^>]*>/)?.[0] ?? "";

    expect(visibleTextOf(html)).toContain("Testing on test 4");
    expect(link).toContain(`href="https://codeforces.com/contest/2305/submission/${ID}"`);
    expect(link).toContain('target="_blank"');
    expect(link).toContain('rel="noopener noreferrer"');
    expect(spokenTextOf(html)).toMatch(new RegExp(`Submission ${ID}\\s+\\(opens in a new tab\\)`));
  });

  test("fades the waiting bar out as Accepted comes in, with the check, its time and memory, marked solved", () => {
    const html = bar(watching(seen({ verdict: "OK", passedTestCount: 12 }), true));

    expect(accentLayer(html)).toContain("opacity-0");
    expect(spinnerLayer(html)).toContain('aria-hidden="true"');
    expect(html).toContain("motion-safe:animate-check-reveal");
    expect(visibleTextOf(html)).toContain("Accepted");
    expect(visibleTextOf(html)).toContain("46 ms · 3240 KB");
    expect(visibleTextOf(html)).toContain("Marked solved.");
  });

  test("shows a wrong answer with a cross and the failing test, never colour alone", () => {
    const html = bar(watching(seen({ verdict: "WRONG_ANSWER", passedTestCount: 2 }), true));

    expect(visibleTextOf(html)).toContain("Wrong answer on test 3");
    expect(html).toContain("text-bad");
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/svg>Wrong answer on test 3/);
  });

  test("words a live round's pretests as Codeforces does", () => {
    const html = bar(watching(seen({ verdict: "OK", pretests: true }), true));

    expect(visibleTextOf(html)).toContain("Pretests passed");
    expect(visibleTextOf(html)).not.toContain("Marked solved.");
  });

  test("offers Check again once it stopped", () => {
    const html = bar(stopChecking(watching()));

    expect(visibleTextOf(html)).toContain("Stopped checking");
    expect(visibleTextOf(html)).toContain("No submission to this problem from Asish_Uchiha in 10 minutes.");
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>Check again<\/button>/);
  });

  test("says why nothing was submitted, with nothing to check again", () => {
    const html = bar(refuseSubmit("2305C", PRESS, "There's no code to submit yet."));

    expect(visibleTextOf(html)).toContain("Not submitted");
    expect(visibleTextOf(html)).toContain("There's no code to submit yet.");
    expect(html).not.toContain("Check again");
  });

  test("keeps following a submission when a later press sends nothing, with a note", () => {
    const html = bar(refuseOrNote(watching(seen()), "2305C", PRESS + 1000, "There's no code to submit yet."));

    expect(visibleTextOf(html)).toContain("Testing on test 4");
    expect(visibleTextOf(html)).toContain("Not submitted: There's no code to submit yet.");
  });

  test("tells screen readers each step from its one live region", () => {
    const html = bar(watching(seen({ verdict: "OK" }), true));

    expect(html).toContain('<p role="status" class="sr-only">Accepted. Marked solved.</p>');
    expect(html.match(/role="status"/g)).toHaveLength(1);
  });
});

describe("VerdictBar on GitHub and the upsolve queue", () => {
  const SENT = { language: "cpp" as const, code: "int main() {}\n" };
  const COMMIT = "https://github.com/someone/cp-solutions/commit/0123456789abcdef0123456789abcdef01234567";

  function accepted(): WatchState {
    return applyReply(
      startWatch("2305C", PRESS, "filled", true, SENT),
      { ok: true, handle: "Asish_Uchiha", since: PRESS / 1000 - 5, submission: seen({ verdict: "OK" }), saved: true },
      PRESS + 3_000,
    );
  }

  test("promises the mockup's line while waiting", () => {
    const waiting = applyReply(
      startWatch("2305C", PRESS, "filled", true, SENT),
      { ok: true, handle: "Asish_Uchiha", since: PRESS / 1000 - 5, submission: null, saved: false },
      PRESS + 500,
    );
    expect(visibleTextOf(bar(waiting))).toContain("On Accepted: saved to GitHub, cleared from upsolve");
  });

  test("links the commit in a new tab and says the queue was cleared", () => {
    const saved = applySolutionReply(startSaving(accepted()), {
      ok: true,
      solution: { status: "committed", url: COMMIT, path: "codeforces/2305/C.cpp" },
      clearedFromUpsolve: true,
    });
    const html = bar(saved);
    const link = html.match(/<a[^>]*github\.com[^>]*>/)?.[0] ?? "";

    expect(link).toContain(`href="${COMMIT}"`);
    expect(link).toContain('target="_blank"');
    expect(visibleTextOf(html)).toContain("Saved to GitHub ↗·cleared from upsolve");
    expect(spokenTextOf(html)).toContain("Saved to GitHub  (opens in a new tab)");
  });

  test("offers Retry when the save didn't get through, and its button calls back", () => {
    let retried = 0;
    let checkedAgain = 0;
    const failed = applySolutionReply(startSaving(accepted()), {
      ok: false,
      error: "Supabase couldn't keep the solution: timeout",
      retryable: false,
    });
    const element = (
      <VerdictBar watch={failed} onCheckAgain={() => (checkedAgain += 1)} onRetrySave={() => (retried += 1)} />
    );
    const html = renderHtml(element);

    expect(visibleTextOf(html)).toContain("Not saved to GitHub: Supabase couldn't keep the solution: timeout");
    expect(html).toMatch(/<button[^>]*>Retry<\/button>/);
    const retry = buttonCalled("Retry", expand(element));
    expect(retry).toBeInstanceOf(Function);
    retry?.();
    expect([retried, checkedAgain]).toEqual([1, 0]);
  });
});

/** The bar's own components, which use no hooks, so a test can call them to see what they render. */
const OWN_COMPONENTS = new Set(["VerdictBar", "BarContent", "SolutionNote"]);

/** The element tree `node` renders, the bar's own components called through to the elements they return. */
function expand(node: ReactNode): ReactNode {
  if (Array.isArray(node)) return node.map(expand);
  if (!isValidElement<Record<string, unknown>>(node)) return node;
  const { type, props } = node;
  if (typeof type === "function" && OWN_COMPONENTS.has(type.name)) {
    return expand((type as (props: Record<string, unknown>) => ReactNode)(props));
  }
  return { ...node, props: { ...props, children: expand(props.children as ReactNode) } } as ReactNode;
}

/** The click handler of the `<button>` labelled `label` in an expanded tree. */
function buttonCalled(label: string, node: ReactNode): (() => void) | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = buttonCalled(label, child as ReactNode);
      if (found) return found;
    }
    return undefined;
  }
  if (!isValidElement<{ children?: ReactNode; onClick?: () => void }>(node)) return undefined;
  if (node.type === "button" && node.props.children === label) return node.props.onClick;
  return buttonCalled(label, node.props.children);
}
