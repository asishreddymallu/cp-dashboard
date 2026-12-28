import { describe, expect, test } from "vitest";
import type { WatchedSubmission, WatchReply } from "@/lib/codeforces/watch-protocol";
import {
  applyReply,
  barView,
  CHECK_EVERY_MS,
  CHECK_SLOWLY_EVERY_MS,
  checkAgain,
  isOverdue,
  nextCheckIn,
  refuseSubmit,
  resumableWatch,
  RETRY_AFTER_MS,
  SLOW_AFTER_MS,
  startWatch,
  STOP_AFTER_MS,
  stopChecking,
  submitRefusal,
  watchAnnouncement,
  withHandoff,
  type WatchState,
} from "./verdict-watch";

const PROBLEM = "2305C";
const PRESS = Date.parse("2026-12-28T10:00:00.000Z");
const BASELINE = 403486266;
const SINCE = PRESS / 1000;

function submission(overrides: Partial<WatchedSubmission> = {}): WatchedSubmission {
  return {
    id: BASELINE + 4,
    verdict: "TESTING",
    passedTestCount: 3,
    timeMs: 46,
    memoryKb: 3240,
    url: `https://codeforces.com/contest/2305/submission/${BASELINE + 4}`,
    ...overrides,
  };
}

function ok(seen: WatchedSubmission | null, saved = false): WatchReply {
  return { ok: true, handle: "Asish_Uchiha", baseline: BASELINE, since: SINCE, submission: seen, saved };
}

/** A watch past its first check, with nothing seen yet. */
function watching(): WatchState {
  return applyReply(startWatch(PROBLEM, PRESS, "copied", true), ok(null), PRESS + 500);
}

describe("checking", () => {
  test("checks at once on Submit, then 3 s after each reply", () => {
    const started = startWatch(PROBLEM, PRESS, "copied", true);
    const first = applyReply(started, ok(null), PRESS + 500);

    expect(nextCheckIn(started)).toBe(0);
    expect(first).toMatchObject({ phase: "checking", baseline: BASELINE, since: SINCE, handle: "Asish_Uchiha" });
    expect(nextCheckIn(first)).toBe(CHECK_EVERY_MS);
  });

  test("slows to every 10 s after two minutes", () => {
    const late = applyReply(watching(), ok(null), PRESS + SLOW_AFTER_MS);

    expect(nextCheckIn(late)).toBe(CHECK_SLOWLY_EVERY_MS);
  });

  test("waits longer after a check that failed, then carries on", () => {
    const busy = applyReply(
      watching(),
      { ok: false, error: "Codeforces user.status: Call limit exceeded", retryable: true, since: SINCE },
      PRESS + 4000,
    );
    const recovered = applyReply(busy, ok(null), PRESS + 10_000);

    expect(busy).toMatchObject({ phase: "checking", failures: 1, error: "Codeforces user.status: Call limit exceeded" });
    expect(nextCheckIn(busy)).toBe(RETRY_AFTER_MS);
    expect(recovered).toMatchObject({ failures: 0, error: null });
  });

  test("keeps the time of the press when the first check fails, to match by time", () => {
    const failedFirst = applyReply(
      startWatch(PROBLEM, PRESS, "copied", true),
      { ok: false, error: "Codeforces user.status: no reply within 10 s", retryable: true, since: SINCE },
      PRESS + 10_000,
    );

    expect(failedFirst).toMatchObject({ baseline: null, since: SINCE, failures: 1 });
    expect(nextCheckIn(failedFirst)).toBe(RETRY_AFTER_MS);
  });

  test("ends at a failure a later check can't fix", () => {
    const failed = applyReply(
      watching(),
      { ok: false, error: "You're signed out. Sign in again to watch for the verdict.", retryable: false, since: null },
      PRESS + 4000,
    );

    expect(failed).toMatchObject({ phase: "failed", error: "You're signed out. Sign in again to watch for the verdict." });
    expect(nextCheckIn(failed)).toBeNull();
  });

  test("follows the submission through its tests until the verdict, then stops", () => {
    const testing = applyReply(watching(), ok(submission()), PRESS + 4000);
    const judged = applyReply(testing, ok(submission({ verdict: "OK", passedTestCount: 12 }), true), PRESS + 8000);

    expect(testing).toMatchObject({ phase: "checking", submission: { verdict: "TESTING" } });
    expect(judged).toMatchObject({ phase: "judged", saved: true });
    expect(nextCheckIn(judged)).toBeNull();
  });

  test("stops ten minutes after Submit, and Check again starts over at once", () => {
    const state = watching();

    expect(isOverdue(state, PRESS + STOP_AFTER_MS - 1)).toBe(false);
    expect(isOverdue(state, PRESS + STOP_AFTER_MS)).toBe(true);

    const stopped = stopChecking(state);
    const again = checkAgain(stopped, PRESS + STOP_AFTER_MS + 5000);

    expect(stopped.phase).toBe("stopped");
    expect(nextCheckIn(stopped)).toBeNull();
    expect(again).toMatchObject({ phase: "checking", baseline: BASELINE, since: SINCE, failures: 0, error: null });
    expect(nextCheckIn(again)).toBe(0);
    expect(isOverdue(again, PRESS + STOP_AFTER_MS + 6000)).toBe(false);
  });

  test("takes a verdict that lands after checking stopped, and nothing else", () => {
    const stopped = stopChecking(watching());

    expect(applyReply(stopped, ok(null), PRESS + STOP_AFTER_MS)).toBe(stopped);
    expect(applyReply(stopped, ok(submission({ verdict: "WRONG_ANSWER" }), true), PRESS + STOP_AFTER_MS).phase).toBe(
      "judged",
    );
  });
});

describe("the bar", () => {
  test("says the code was copied and the page opened, in the mockup's words", () => {
    expect(barView(watching())).toEqual({
      tone: "pending",
      title: "Waiting for verdict",
      detail: "Code copied and the Codeforces submit page opened in a new tab. Paste, submit, and the verdict appears here.",
      stats: null,
      link: null,
      note: "Watching Asish_Uchiha on Codeforces",
      checkAgain: false,
    });
  });

  test("says when the userscript filled the form, or the code couldn't be copied", () => {
    expect(barView(withHandoff(watching(), "filled")).detail).toBe(
      "The userscript filled in Codeforces' submit form in a new tab. Check it, click Submit, and the verdict appears here.",
    );
    expect(barView(withHandoff(watching(), "not_copied")).detail).toBe(
      "The Codeforces submit page opened in a new tab, but your code couldn't be copied. Copy it from the editor, paste it there and submit.",
    );
  });

  test("links to the submit page when the browser blocked the tab", () => {
    const blocked = startWatch(PROBLEM, PRESS, "copied", false);

    expect(barView(blocked)).toMatchObject({
      detail: "Code copied, but the browser blocked the new tab. Open the submit page, paste and submit.",
      link: { href: "https://codeforces.com/contest/2305/submit/C", label: "Open the submit page" },
    });
  });

  test("shows the queue, then the test being run, with a link to the submission", () => {
    expect(barView(applyReply(watching(), ok(submission({ verdict: null, passedTestCount: 0 })), PRESS))).toMatchObject({
      tone: "pending",
      title: "In queue",
    });
    expect(barView(applyReply(watching(), ok(submission()), PRESS))).toMatchObject({
      tone: "pending",
      title: "Testing on test 4",
      link: { href: `https://codeforces.com/contest/2305/submission/${BASELINE + 4}`, label: `Submission ${BASELINE + 4}` },
    });
  });

  test("shows Accepted with its time and memory, marked solved", () => {
    const accepted = applyReply(watching(), ok(submission({ verdict: "OK", passedTestCount: 12 }), true), PRESS);

    expect(barView(accepted)).toEqual({
      tone: "ok",
      title: "Accepted",
      detail: "Marked solved.",
      stats: "46 ms · 3240 KB",
      link: { href: `https://codeforces.com/contest/2305/submission/${BASELINE + 4}`, label: `Submission ${BASELINE + 4}` },
      note: null,
      checkAgain: false,
    });
    expect(watchAnnouncement(accepted)).toBe("Accepted. Marked solved.");
  });

  test("names the test a wrong answer failed on", () => {
    const wrong = applyReply(watching(), ok(submission({ verdict: "WRONG_ANSWER", passedTestCount: 2 }), true), PRESS);

    expect(barView(wrong)).toMatchObject({ tone: "bad", title: "Wrong answer on test 3", detail: null });
  });

  test("sends a compilation error to Codeforces' page for the message, without time and memory", () => {
    const failed = applyReply(watching(), ok(submission({ verdict: "COMPILATION_ERROR", passedTestCount: 0 }), true), PRESS);

    expect(barView(failed)).toMatchObject({
      tone: "bad",
      title: "Compilation error",
      detail: "Codeforces shows the compiler's message on the submission's page.",
      stats: null,
    });
  });

  test("says when a verdict isn't saved yet", () => {
    const unsaved = applyReply(watching(), ok(submission({ verdict: "OK" }), false), PRESS);

    expect(barView(unsaved).detail).toBe("Not saved yet: the next sync saves it.");
    expect(watchAnnouncement(unsaved)).toBe("Accepted");
  });

  test("offers Check again once it stopped, saying what it last saw", () => {
    expect(barView(stopChecking(watching()))).toMatchObject({
      tone: "neutral",
      title: "Stopped checking",
      detail: "No submission to this problem from Asish_Uchiha in 10 minutes.",
      checkAgain: true,
    });
    expect(barView(stopChecking(applyReply(watching(), ok(submission()), PRESS))).detail).toBe(
      "Still testing on test 4 after 10 minutes.",
    );
  });

  test("says why watching failed, with Check again", () => {
    const failed = applyReply(
      watching(),
      { ok: false, error: "There's no Codeforces account to watch: cp_accounts has no 'cf' row.", retryable: false, since: SINCE },
      PRESS,
    );

    expect(barView(failed)).toMatchObject({
      tone: "bad",
      title: "Couldn't watch for the verdict",
      detail: "There's no Codeforces account to watch: cp_accounts has no 'cf' row.",
      checkAgain: true,
    });
  });

  test("notes a retry while checks fail", () => {
    const busy = applyReply(
      watching(),
      { ok: false, error: "Couldn't reach the dashboard.", retryable: true, since: null },
      PRESS,
    );

    expect(barView(busy).note).toBe("Trying again: Couldn't reach the dashboard.");
  });

  test("says why Submit sent nothing", () => {
    const refused = refuseSubmit(PROBLEM, PRESS, "There's no code to submit yet.");

    expect(barView(refused)).toMatchObject({ tone: "bad", title: "Not submitted", detail: "There's no code to submit yet." });
    expect(nextCheckIn(refused)).toBeNull();
  });

  test("announces each step once, not every test", () => {
    expect(watchAnnouncement(watching())).toBe("Waiting for verdict");
    expect(watchAnnouncement(applyReply(watching(), ok(submission({ passedTestCount: 3 })), PRESS))).toBe("Testing");
    expect(watchAnnouncement(applyReply(watching(), ok(submission({ passedTestCount: 9 })), PRESS))).toBe("Testing");
    expect(watchAnnouncement(stopChecking(watching()))).toBe("Stopped checking");
  });
});

describe("submitRefusal", () => {
  test("lets code through, but not nothing or more than Codeforces takes", () => {
    expect(submitRefusal("int main() {}")).toBeNull();
    expect(submitRefusal("  \n")).toBe("There's no code to submit yet.");
    expect(submitRefusal("x".repeat(65_537))).toBe("Your code is over 64 KB, Codeforces' limit.");
  });
});

describe("resumableWatch", () => {
  const stored = () => JSON.parse(JSON.stringify(watching())) as unknown;

  test("picks up a watch that was checking when the page reloaded", () => {
    expect(resumableWatch(stored(), PROBLEM, PRESS + 60_000)).toEqual(watching());
  });

  test("lets go of one that ran out of time, ended, is for another problem, or isn't a watch", () => {
    expect(resumableWatch(stored(), PROBLEM, PRESS + STOP_AFTER_MS)).toBeNull();
    expect(resumableWatch(JSON.parse(JSON.stringify(stopChecking(watching()))), PROBLEM, PRESS)).toBeNull();
    expect(resumableWatch(stored(), "2305D", PRESS)).toBeNull();
    expect(resumableWatch({ problemId: PROBLEM, phase: "checking" }, PROBLEM, PRESS)).toBeNull();
    expect(resumableWatch(null, PROBLEM, PRESS)).toBeNull();
  });
});
