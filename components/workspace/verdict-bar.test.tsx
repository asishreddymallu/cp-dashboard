import { describe, expect, test } from "vitest";
import type { WatchedSubmission } from "@/lib/codeforces/watch-protocol";
import { applyReply, refuseSubmit, startWatch, stopChecking, type WatchState } from "@/lib/workspace/verdict-watch";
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
    ...overrides,
  };
}

function watching(submission: WatchedSubmission | null = null, saved = false): WatchState {
  return applyReply(
    startWatch("2305C", PRESS, "copied", true),
    { ok: true, handle: "Asish_Uchiha", baseline: ID - 4, since: PRESS / 1000, submission, saved },
    PRESS + 500,
  );
}

const bar = (watch: WatchState | null) => renderHtml(<VerdictBar watch={watch} onCheckAgain={noop} />);

describe("VerdictBar", () => {
  test("shows nothing before the first Submit, but keeps its live region ready", () => {
    const html = bar(null);

    expect(html).toContain('role="status"');
    expect(visibleTextOf(html)).toBe("");
  });

  test("waits on the accent bar with its spinner, in the mockup's words", () => {
    const html = bar(watching());

    expect(html).toContain("bg-accent-bg");
    expect(html).toContain('data-icon="spinner"');
    expect(visibleTextOf(html)).toContain("Waiting for verdict");
    expect(visibleTextOf(html)).toContain(
      "Code copied and the Codeforces submit page opened in a new tab. Paste, submit, and the verdict appears here.",
    );
    expect(visibleTextOf(html)).toContain("Watching Asish_Uchiha on Codeforces");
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

  test("celebrates Accepted with the check, its time and memory, marked solved", () => {
    const html = bar(watching(seen({ verdict: "OK", passedTestCount: 12 }), true));

    expect(html).not.toContain('data-icon="spinner"');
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

  test("tells screen readers each step from its one live region", () => {
    const html = bar(watching(seen({ verdict: "OK" }), true));

    expect(html).toContain('<p role="status" class="sr-only">Accepted. Marked solved.</p>');
    expect(html.match(/role="status"/g)).toHaveLength(1);
  });
});
