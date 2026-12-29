import { describe, expect, test } from "vitest";
import type { WatchedSubmission, WatchReply } from "@/lib/codeforces/watch-protocol";
import {
  applyReply,
  applySolutionReply,
  barView,
  CHECK_EVERY_MS,
  CHECK_SLOWLY_EVERY_MS,
  checkAgain,
  isOverdue,
  nextCheckIn,
  refuseOrNote,
  refuseSubmit,
  resumableWatch,
  retrySave,
  RETRY_AFTER_MS,
  SAVE_RETRIES,
  saveDelay,
  solutionRequest,
  startSaving,
  SLOW_AFTER_MS,
  startWatch,
  STOP_AFTER_MS,
  stopChecking,
  submitRefusal,
  watchAnnouncement,
  wantsSave,
  watchRequest,
  withHandoff,
  worthKeeping,
  type SentCode,
  type WatchState,
} from "./verdict-watch";
import type { PendingWait, SolutionReply } from "@/lib/solutions/protocol";

const PROBLEM = "2305C";
const PRESS = Date.parse("2026-12-28T10:00:00.000Z");
const SINCE = PRESS / 1000 - 5;
const ID = 403486270;

function submission(overrides: Partial<WatchedSubmission> = {}): WatchedSubmission {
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

function ok(seen: WatchedSubmission | null, saved = false): WatchReply {
  return { ok: true, handle: "Asish_Uchiha", since: SINCE, submission: seen, saved };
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
    expect(first).toMatchObject({ phase: "checking", since: SINCE, handle: "Asish_Uchiha" });
    expect(nextCheckIn(first)).toBe(CHECK_EVERY_MS);
  });

  test("slows to every 10 s after two minutes", () => {
    expect(nextCheckIn(applyReply(watching(), ok(null), PRESS + SLOW_AFTER_MS))).toBe(CHECK_SLOWLY_EVERY_MS);
  });

  test("says how long ago Submit was pressed until a check fixes where matching starts", () => {
    const started = startWatch(PROBLEM, PRESS, "copied", true);
    const unreachable = applyReply(
      started,
      { ok: false, error: "Couldn't reach the dashboard.", retryable: true, since: null },
      PRESS + 1_000,
    );

    expect(watchRequest(started, PRESS)).toEqual({ problemId: PROBLEM, since: null, elapsedMs: 0 });
    // A check that never got through can't fix it: the next one still measures from the press.
    expect(watchRequest(unreachable, PRESS + 7_000)).toEqual({ problemId: PROBLEM, since: null, elapsedMs: 7_000 });
    expect(watchRequest(watching(), PRESS + 60_000)).toEqual({ problemId: PROBLEM, since: SINCE, elapsedMs: 60_000 });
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

  test("keeps where matching starts when a failed check could fix it", () => {
    const failedFirst = applyReply(
      startWatch(PROBLEM, PRESS, "copied", true),
      { ok: false, error: "Codeforces user.status: no reply within 10 s", retryable: true, since: SINCE },
      PRESS + 10_000,
    );

    expect(failedFirst).toMatchObject({ since: SINCE, failures: 1 });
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

  test("stops ten minutes after Submit, and Check again starts over at once from the same press", () => {
    const state = watching();

    expect(isOverdue(state, PRESS + STOP_AFTER_MS - 1)).toBe(false);
    expect(isOverdue(state, PRESS + STOP_AFTER_MS)).toBe(true);

    const stopped = stopChecking(state);
    const again = checkAgain(stopped, PRESS + STOP_AFTER_MS + 5000);

    expect(stopped.phase).toBe("stopped");
    expect(nextCheckIn(stopped)).toBeNull();
    expect(again).toMatchObject({ phase: "checking", pressedAt: PRESS, since: SINCE, failures: 0, error: null });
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

describe("a press of Submit with nothing to send", () => {
  test("leaves a watch that is checking alone, with a note", () => {
    const testing = applyReply(watching(), ok(submission()), PRESS + 4000);
    const noted = refuseOrNote(testing, PROBLEM, PRESS + 5000, "There's no code to submit yet.");

    expect(noted).toMatchObject({ phase: "checking", pressedAt: PRESS, submission: { id: ID } });
    expect(barView(noted).note).toBe("Not submitted: There's no code to submit yet.");
    expect(watchAnnouncement(noted)).toBe("Not submitted: There's no code to submit yet.");
  });

  test("says why when nothing is being watched", () => {
    const refused = refuseOrNote(null, PROBLEM, PRESS, "There's no code to submit yet.");

    expect(refused).toEqual(refuseSubmit(PROBLEM, PRESS, "There's no code to submit yet."));
    expect(barView(refused)).toMatchObject({ tone: "bad", title: "Not submitted", detail: "There's no code to submit yet." });
    expect(nextCheckIn(refused)).toBeNull();
  });
});

describe("the bar", () => {
  test("says the code was copied and the page opened, in the mockup's words", () => {
    expect(barView(watching())).toEqual({
      tone: "pending",
      title: "Waiting for verdict",
      progress: "Waiting for verdict",
      detail: "Code copied and the Codeforces submit page opened in a new tab. Paste, submit, and the verdict appears here.",
      stats: null,
      link: null,
      note: "Watching Asish_Uchiha on Codeforces",
      checkAgain: false,
      solution: null,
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
    expect(barView(startWatch(PROBLEM, PRESS, "copied", false))).toMatchObject({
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
      link: { href: `https://codeforces.com/contest/2305/submission/${ID}`, label: `Submission ${ID}` },
    });
  });

  test("shows Accepted with its time and memory, marked solved", () => {
    const accepted = applyReply(watching(), ok(submission({ verdict: "OK", passedTestCount: 12 }), true), PRESS);

    expect(barView(accepted)).toEqual({
      tone: "ok",
      title: "Accepted",
      progress: "Testing",
      detail: "Marked solved.",
      stats: "46 ms · 3240 KB",
      link: { href: `https://codeforces.com/contest/2305/submission/${ID}`, label: `Submission ${ID}` },
      note: null,
      checkAgain: false,
      solution: null,
    });
    expect(watchAnnouncement(accepted)).toBe("Accepted. Marked solved.");
  });

  test("words a live round's pretests as Codeforces does, without claiming it solved", () => {
    const testing = applyReply(watching(), ok(submission({ pretests: true })), PRESS);
    const passed = applyReply(watching(), ok(submission({ verdict: "OK", pretests: true }), true), PRESS);

    expect(barView(testing).title).toBe("Testing on pretest 4");
    expect(barView(passed)).toMatchObject({
      tone: "ok",
      title: "Pretests passed",
      detail: "The full tests run after the round.",
    });
    expect(watchAnnouncement(passed)).toBe("Pretests passed");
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

  test("says the checks kept failing, rather than that nothing was submitted", () => {
    const failing = applyReply(
      watching(),
      { ok: false, error: "Couldn't reach the dashboard.", retryable: true, since: SINCE },
      PRESS + STOP_AFTER_MS - 1,
    );

    expect(barView(stopChecking(failing))).toMatchObject({
      title: "Stopped checking",
      detail: "The checks kept failing, last with: Couldn't reach the dashboard.",
      checkAgain: true,
    });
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
    const busy = applyReply(watching(), { ok: false, error: "Couldn't reach the dashboard.", retryable: true, since: null }, PRESS);

    expect(barView(busy).note).toBe("Trying again: Couldn't reach the dashboard.");
  });

  test("announces each step once: waiting, the queue, testing, not every test", () => {
    expect(watchAnnouncement(watching())).toBe("Waiting for verdict");
    expect(watchAnnouncement(applyReply(watching(), ok(submission({ verdict: null, passedTestCount: 0 })), PRESS))).toBe(
      "In queue",
    );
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

describe("saving an Accepted's code to GitHub", () => {
  const SENT: SentCode = { language: "cpp", code: "int main() {}\n" };
  const COMMIT = "https://github.com/someone/cp-solutions/commit/0123456789abcdef0123456789abcdef01234567";
  const SAVED: SolutionReply = {
    ok: true,
    solution: { status: "committed", url: COMMIT, path: "codeforces/2305/C.cpp" },
    clearedFromUpsolve: true,
  };

  /** A watch whose Submit sent code, at the verdict `verdict`. */
  function judged(verdict = "OK", sent: SentCode | null = SENT): WatchState {
    const started = startWatch(PROBLEM, PRESS, "filled", true, sent);
    return applyReply(started, ok(submission({ verdict, passedTestCount: 12 }), true), PRESS + 3_000);
  }

  /** A watch that stopped while its submission was still being judged. */
  function stoppedWhileTesting(sent: SentCode | null = SENT): WatchState {
    const started = startWatch(PROBLEM, PRESS, "filled", true, sent);
    return stopChecking(applyReply(started, ok(submission()), PRESS + 3_000));
  }

  const answered = (reply: SolutionReply, state = judged()) => applySolutionReply(startSaving(state), reply);
  const pending = (wait: PendingWait, reason = "x"): SolutionReply => ({
    ok: true,
    solution: { status: "pending", reason, wait },
    clearedFromUpsolve: true,
  });

  test("promises the mockup's line while waiting for the verdict", () => {
    const waiting = applyReply(startWatch(PROBLEM, PRESS, "filled", true, SENT), ok(null), PRESS + 500);
    expect(barView(waiting).solution).toEqual({
      link: null,
      text: "On Accepted: saved to GitHub, cleared from upsolve",
      retry: false,
    });
  });

  test("owes a save for an Accepted to code Submit sent, and nothing else", () => {
    expect(wantsSave(judged())).toBe(true);
    expect(solutionRequest(judged())).toEqual({ problemId: PROBLEM, submissionId: ID, language: "cpp", code: SENT.code });
    expect(wantsSave(judged("WRONG_ANSWER"))).toBe(false);
    expect(wantsSave(judged("OK", null))).toBe(false);
    expect(solutionRequest(judged("OK", null))).toBeNull();
    expect(wantsSave(applyReply(startWatch(PROBLEM, PRESS, "filled", true, SENT), ok(submission()), PRESS))).toBe(false);
  });

  test("keeps the code of a submission still being judged when checking stops", () => {
    const stopped = stoppedWhileTesting();
    expect(wantsSave(stopped)).toBe(true);
    expect(worthKeeping(stopped)).toBe(true);
    expect(barView(stopped).solution?.text).toBe("Keeping your code, to save it to GitHub if it's Accepted…");

    const kept = answered(pending("verdict"), stopped);
    expect(barView(kept).solution?.text).toBe("Your code is kept: if it's Accepted, the next sync saves it to GitHub.");
    expect(worthKeeping(kept)).toBe(false);

    // Nothing to keep when no submission was seen, or Submit sent no code.
    const nothingSeen = stopChecking(applyReply(startWatch(PROBLEM, PRESS, "filled", true, SENT), ok(null), PRESS + 500));
    expect(wantsSave(nothingSeen)).toBe(false);
    expect(barView(nothingSeen).solution).toBeNull();
    expect(wantsSave(stoppedWhileTesting(null))).toBe(false);
  });

  test("sends kept code again after Check again finds the Accepted, to commit it at once", () => {
    const kept = answered(pending("verdict"), stoppedWhileTesting());
    const again = applyReply(checkAgain(kept, PRESS + 700_000), ok(submission({ verdict: "OK" }), true), PRESS + 701_000);
    expect(again.solution).toBeNull();
    expect(wantsSave(again)).toBe(true);
  });

  test("shows the save under way, then the commit and the cleared queue", () => {
    const saving = startSaving(judged());
    expect(barView(saving).solution).toEqual({ link: null, text: "Saving to GitHub…", retry: false });

    const saved = applySolutionReply(saving, SAVED);
    expect(wantsSave(saved)).toBe(false);
    expect(barView(saved).solution).toEqual({
      link: { href: COMMIT, label: "Saved to GitHub" },
      text: "cleared from upsolve",
      retry: false,
    });
  });

  test("says each step once: the verdict, then where the code went", () => {
    expect(watchAnnouncement(startSaving(judged()))).toBe("Accepted. Marked solved.");
    expect(watchAnnouncement(applySolutionReply(startSaving(judged()), SAVED))).toBe(
      "Saved to GitHub, cleared from upsolve",
    );
    const failed = answered({ ok: false, error: "Couldn't reach the dashboard.", retryable: false });
    expect(watchAnnouncement(failed)).toBe("Not saved to GitHub: Couldn't reach the dashboard.");
  });

  test("tries again a few times, RETRY_AFTER_MS apart, then offers Retry", () => {
    const failure = { ok: false as const, error: "Couldn't reach the dashboard.", retryable: true };
    let state = startSaving(judged());
    expect(saveDelay(state)).toBe(0);
    for (let tries = 1; tries <= SAVE_RETRIES; tries += 1) {
      state = applySolutionReply(state, failure);
      expect(state.solution).toEqual({ phase: "saving", failures: tries });
      expect(saveDelay(state)).toBe(RETRY_AFTER_MS);
    }
    expect(barView(state).solution?.text).toBe("Saving to GitHub… Trying again.");

    state = applySolutionReply(state, failure);
    expect(state.solution).toEqual({ phase: "failed", error: "Couldn't reach the dashboard.", retryable: true });
    expect(barView(state).solution).toEqual({
      link: null,
      text: "Not saved to GitHub: Couldn't reach the dashboard.",
      retry: true,
    });
    expect(retrySave(state).solution).toEqual({ phase: "saving", failures: 0 });
  });

  test("asks again while another request is committing the code", () => {
    const busy = answered(pending("busy", "Saving to GitHub now, in another tab or the sync."));
    expect(busy.solution).toEqual({ phase: "saving", failures: 1 });

    let state = busy;
    for (let tries = 2; tries <= SAVE_RETRIES + 1; tries += 1) {
      state = applySolutionReply(state, pending("busy", "Saving to GitHub now, in another tab or the sync."));
    }
    expect(state.solution?.phase).toBe("done");
    expect(barView(state).solution?.retry).toBe(true);
  });

  test("gives up at once on a refusal", () => {
    const refused = answered({
      ok: false,
      error: "Codeforces judged it as PyPy 3-64, but the workspace sent C++20 (GCC), so its code isn't saved.",
      retryable: false,
    });
    expect(refused.solution).toMatchObject({ phase: "failed", retryable: false });
    expect(worthKeeping(refused)).toBe(false);
  });

  test("words a solution held for the system tests, waiting for the verdict, kept for later, or skipped", () => {
    const line = (reply: SolutionReply) => barView(answered(reply)).solution;

    expect(line(pending("tests"))).toEqual({
      link: null,
      text: "Saved to GitHub after the system tests · cleared from upsolve",
      retry: false,
    });
    expect(line(pending("verdict"))).toEqual({
      link: null,
      text: "Saved to GitHub with the next sync · cleared from upsolve",
      retry: false,
    });
    expect(line(pending("retry", "GitHub failed (HTTP 502)"))).toEqual({
      link: null,
      text: "Not on GitHub yet: GitHub failed (HTTP 502)",
      retry: true,
    });
    expect(
      line({ ok: true, solution: { status: "skipped", reason: "A later Accepted is already saved." }, clearedFromUpsolve: false }),
    ).toEqual({ link: null, text: "Not saved to GitHub: A later Accepted is already saved.", retry: false });
  });

  test("lets Retry send a solution GitHub turned away, but not a held or saved one", () => {
    const kept = answered(pending("retry"));
    const held = answered(pending("tests"));

    expect(retrySave(kept).solution).toEqual({ phase: "saving", failures: 0 });
    expect(retrySave(held)).toBe(held);
    expect(retrySave(answered(SAVED)).solution?.phase).toBe("done");
  });

  test("keeps a watch through a reload until its save has an answer", () => {
    const saving = startSaving(judged());
    const stored: unknown = JSON.parse(JSON.stringify(saving));

    expect(worthKeeping(saving)).toBe(true);
    // Long after the checking would have stopped, the save is still owed.
    expect(resumableWatch(stored, PROBLEM, PRESS + STOP_AFTER_MS * 3)).toEqual(saving);
    expect(worthKeeping(applySolutionReply(saving, SAVED))).toBe(false);
  });

  test("keeps a save that ran out of tries, and sends it again after a reload", () => {
    const failed = answered({ ok: false, error: "Couldn't reach the dashboard.", retryable: true }, judged());
    const outOfTries = { ...failed, solution: { phase: "failed" as const, error: "Couldn't reach the dashboard.", retryable: true } };

    expect(worthKeeping(outOfTries)).toBe(true);
    const resumed = resumableWatch(JSON.parse(JSON.stringify(outOfTries)), PROBLEM, PRESS + STOP_AFTER_MS * 3);
    expect(resumed?.solution).toEqual({ phase: "saving", failures: 0 });
    expect(resumed && wantsSave(resumed)).toBe(true);
  });

  test("picks up a watch the previous build kept, which has no code to save", () => {
    const stored = JSON.parse(JSON.stringify(watching())) as Record<string, unknown>;
    const old = Object.fromEntries(Object.entries(stored).filter(([key]) => key !== "sent" && key !== "solution"));
    expect(resumableWatch(old, PROBLEM, PRESS + 60_000)).toEqual(watching());
  });

  test("won't resume a stored watch whose code isn't code in a language it knows", () => {
    const stored = JSON.parse(JSON.stringify(startSaving(judged()))) as Record<string, unknown>;
    expect(resumableWatch({ ...stored, sent: { language: "rust", code: "fn main() {}" } }, PROBLEM, PRESS)).toBeNull();
    expect(resumableWatch({ ...stored, solution: { phase: "done" } }, PROBLEM, PRESS)).toBeNull();
  });
});
