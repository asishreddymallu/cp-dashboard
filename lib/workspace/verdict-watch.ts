import { submitPageUrl } from "@/lib/codeforces/problem-id";
import { isFinal, type WatchedSubmission, type WatchReply } from "@/lib/codeforces/watch-protocol";
import { MAX_CODE_BYTES } from "@/lib/run/limits";
import { submissionVerdict, type Tone } from "./format";

/** After a reply, the next check comes this soon: Codeforces allows one call every 2 s… */
export const CHECK_EVERY_MS = 3_000;
/** …then less often, once checking has gone on this long… */
export const SLOW_AFTER_MS = 2 * 60_000;
export const CHECK_SLOWLY_EVERY_MS = 10_000;
/** …and after a check that failed, this long. */
export const RETRY_AFTER_MS = 6_000;
/** Checking stops this long after the press of Submit, or of Check again. */
export const STOP_AFTER_MS = 10 * 60_000;

const KB = 1024;
const MINUTE_MS = 60_000;

/** How the code went to Codeforces' submit page: filled in by the userscript, on the clipboard, or neither. */
export type Handoff = "filled" | "copied" | "not_copied";

export type WatchPhase = "checking" | "judged" | "stopped" | "failed" | "refused";

/** One Submit's watch for its verdict (docs/DESIGN.md, the verdict bar). */
export interface WatchState {
  problemId: string;
  /** When checking last started: the press of Submit, or of Check again (epoch ms). */
  checkingSince: number;
  /** When the last reply came; null when none has since checking started. */
  checkedAt: number | null;
  baseline: number | null;
  since: number | null;
  /** The Codeforces handle being watched, once the route has said. */
  handle: string | null;
  /** The newest submission to the problem since the press, as last seen. */
  submission: WatchedSubmission | null;
  /** The submission's final verdict is saved: an Accepted counts as solved. */
  saved: boolean;
  phase: WatchPhase;
  /** Why the last check failed (while retrying), or why the watch failed or was refused. */
  error: string | null;
  /** Checks that failed in a row. */
  failures: number;
  handoff: Handoff;
  /** Whether the submit page opened in a new tab; a blocked tab leaves a link to it. */
  tabOpened: boolean;
}

/** What the verdict bar shows (components/workspace/verdict-bar.tsx). */
export interface VerdictBarView {
  /** pending: the accent bar with its spinner; ok and bad: a verdict chip; neutral: words only. */
  tone: "pending" | Tone;
  title: string;
  /** What happened, or what to do next. */
  detail: string | null;
  /** Time and memory as Codeforces gives them. */
  stats: string | null;
  link: { href: string; label: string } | null;
  /** A quiet note at the bar's end: whose submissions are watched, or a retry. */
  note: string | null;
  checkAgain: boolean;
}

/** Why Submit can't send this code, or null when it can. */
export function submitRefusal(code: string): string | null {
  if (code.trim() === "") return "There's no code to submit yet.";
  if (new TextEncoder().encode(code).length > MAX_CODE_BYTES) {
    return `Your code is over ${MAX_CODE_BYTES / KB} KB, Codeforces' limit.`;
  }
  return null;
}

export function startWatch(problemId: string, now: number, handoff: Handoff, tabOpened: boolean): WatchState {
  return {
    problemId,
    checkingSince: now,
    checkedAt: null,
    baseline: null,
    since: null,
    handle: null,
    submission: null,
    saved: false,
    phase: "checking",
    error: null,
    failures: 0,
    handoff,
    tabOpened,
  };
}

/** Submit pressed with nothing it can send: the bar says why, and nothing is watched. */
export function refuseSubmit(problemId: string, now: number, reason: string): WatchState {
  return { ...startWatch(problemId, now, "copied", false), phase: "refused", error: reason };
}

/** The clipboard answers after the press: records how the code went. */
export function withHandoff(state: WatchState, handoff: Handoff): WatchState {
  return { ...state, handoff };
}

export function applyReply(state: WatchState, reply: WatchReply, now: number): WatchState {
  if (reply.ok) {
    const submission = reply.submission ?? state.submission;
    const judged = submission !== null && isFinal(submission);
    // A reply that lands after checking ended only counts if it brings the verdict.
    if (state.phase !== "checking" && !judged) return state;
    return {
      ...state,
      checkedAt: now,
      handle: reply.handle,
      baseline: reply.baseline,
      since: reply.since,
      submission,
      saved: judged && reply.saved,
      phase: judged ? "judged" : "checking",
      error: null,
      failures: 0,
    };
  }
  if (state.phase !== "checking") return state;
  const since = state.since ?? reply.since;
  if (reply.retryable) return { ...state, checkedAt: now, since, error: reply.error, failures: state.failures + 1 };
  return { ...state, checkedAt: now, since, phase: "failed", error: reply.error, failures: 0 };
}

/** Starts checking again, from now, for the same submission. */
export function checkAgain(state: WatchState, now: number): WatchState {
  return { ...state, phase: "checking", checkingSince: now, checkedAt: null, error: null, failures: 0 };
}

export function stopChecking(state: WatchState): WatchState {
  return state.phase === "checking" ? { ...state, phase: "stopped" } : state;
}

export function isOverdue(state: WatchState, now: number): boolean {
  return state.phase === "checking" && now - state.checkingSince >= STOP_AFTER_MS;
}

/**
 * How long after the last reply the next check goes, or null when none is
 * due: at once to start, every 3 s for two minutes, then every 10 s, and 6 s
 * after a failure. One check is out at a time (use-verdict-watch.ts).
 */
export function nextCheckIn(state: WatchState): number | null {
  if (state.phase !== "checking") return null;
  if (state.failures > 0) return RETRY_AFTER_MS;
  if (state.checkedAt === null) return 0;
  return state.checkedAt - state.checkingSince < SLOW_AFTER_MS ? CHECK_EVERY_MS : CHECK_SLOWLY_EVERY_MS;
}

export function barView(state: WatchState): VerdictBarView {
  const quiet = { stats: null, note: null, checkAgain: false };
  switch (state.phase) {
    case "checking":
      return checkingView(state);
    case "judged":
      return state.submission ? judgedView(state.submission, state.saved) : checkingView(state);
    case "stopped":
      return {
        ...quiet,
        tone: "neutral",
        title: "Stopped checking",
        detail: stoppedDetail(state),
        link: submissionLink(state.submission),
        checkAgain: true,
      };
    case "failed":
      return {
        ...quiet,
        tone: "bad",
        title: "Couldn't watch for the verdict",
        detail: state.error,
        link: submissionLink(state.submission),
        checkAgain: true,
      };
    case "refused":
      return { ...quiet, tone: "bad", title: "Not submitted", detail: state.error, link: null };
  }
}

/** What the bar's live region says: once a step, not on every test. */
export function watchAnnouncement(state: WatchState): string {
  switch (state.phase) {
    case "checking":
      return state.submission === null ? "Waiting for verdict" : "Testing";
    case "judged": {
      const { title, detail } = barView(state);
      return detail === SOLVED ? `${title}. ${SOLVED}` : title;
    }
    case "stopped":
      return "Stopped checking";
    case "failed":
      return `Couldn't watch for the verdict: ${state.error ?? ""}`;
    case "refused":
      return `Not submitted: ${state.error ?? ""}`;
  }
}

/** A watch kept in the tab's session storage, if it's still worth resuming after a reload. */
export function resumableWatch(value: unknown, problemId: string, now: number): WatchState | null {
  if (!isWatchState(value) || value.problemId !== problemId) return null;
  return value.phase === "checking" && !isOverdue(value, now) ? value : null;
}

const SOLVED = "Marked solved.";

function checkingView(state: WatchState): VerdictBarView {
  const { submission } = state;
  const view = {
    tone: "pending" as const,
    stats: null,
    note: retryNote(state) ?? (state.handle ? `Watching ${state.handle} on Codeforces` : null),
    checkAgain: false,
  };
  if (submission === null) {
    const link = state.tabOpened ? null : { href: submitPageUrl(state.problemId), label: "Open the submit page" };
    return { ...view, title: "Waiting for verdict", detail: handoffDetail(state), link };
  }
  return { ...view, title: progress(submission), detail: null, link: submissionLink(submission) };
}

function judgedView(submission: WatchedSubmission, saved: boolean): VerdictBarView {
  const { tone, label } = submissionVerdict(submission.verdict ?? "", submission.passedTestCount);
  const compileError = submission.verdict === "COMPILATION_ERROR";
  let detail: string | null = null;
  if (!saved) detail = "Not saved yet: the next sync saves it.";
  else if (submission.verdict === "OK") detail = SOLVED;
  else if (compileError) detail = "Codeforces shows the compiler's message on the submission's page.";
  return {
    tone,
    title: label,
    detail,
    stats: compileError ? null : `${submission.timeMs} ms · ${submission.memoryKb} KB`,
    link: submissionLink(submission),
    note: null,
    checkAgain: false,
  };
}

/** "In queue", then "Testing on test 4": the test being run is one past those passed. */
function progress(submission: WatchedSubmission): string {
  return submission.verdict === null ? "In queue" : `Testing on test ${submission.passedTestCount + 1}`;
}

function stoppedDetail({ submission, handle }: WatchState): string {
  const minutes = STOP_AFTER_MS / MINUTE_MS;
  if (submission !== null) return `Still ${progress(submission).toLowerCase()} after ${minutes} minutes.`;
  return `No submission to this problem from ${handle ?? "your account"} in ${minutes} minutes.`;
}

function retryNote({ failures, error }: WatchState): string | null {
  return failures > 0 ? `Trying again: ${error ?? "the last check failed"}` : null;
}

function submissionLink(submission: WatchedSubmission | null): VerdictBarView["link"] {
  return submission ? { href: submission.url, label: `Submission ${submission.id}` } : null;
}

/** Where the code is, and what to do on Codeforces. The copied-and-opened words are the mockup's. */
function handoffDetail({ handoff, tabOpened }: WatchState): string {
  if (!tabOpened) {
    if (handoff === "filled") return "The browser blocked the new tab. Open the submit page, and the userscript fills it in.";
    if (handoff === "copied") return "Code copied, but the browser blocked the new tab. Open the submit page, paste and submit.";
    return "The browser blocked the new tab and couldn't copy your code. Copy it from the editor, then open the submit page.";
  }
  if (handoff === "filled") {
    return "The userscript filled in Codeforces' submit form in a new tab. Check it, click Submit, and the verdict appears here.";
  }
  if (handoff === "copied") {
    return "Code copied and the Codeforces submit page opened in a new tab. Paste, submit, and the verdict appears here.";
  }
  return "The Codeforces submit page opened in a new tab, but your code couldn't be copied. Copy it from the editor, paste it there and submit.";
}

const PHASES: readonly WatchPhase[] = ["checking", "judged", "stopped", "failed", "refused"];
const HANDOFFS: readonly Handoff[] = ["filled", "copied", "not_copied"];

/** A WatchState as JSON gave it back: every field there, with its type. */
function isWatchState(value: unknown): value is WatchState {
  if (typeof value !== "object" || value === null) return false;
  const state = value as Record<string, unknown>;
  return (
    typeof state.problemId === "string" &&
    typeof state.checkingSince === "number" &&
    (state.checkedAt === null || typeof state.checkedAt === "number") &&
    (state.baseline === null || typeof state.baseline === "number") &&
    (state.since === null || typeof state.since === "number") &&
    (state.handle === null || typeof state.handle === "string") &&
    (state.submission === null || isStoredSubmission(state.submission)) &&
    typeof state.saved === "boolean" &&
    PHASES.includes(state.phase as WatchPhase) &&
    (state.error === null || typeof state.error === "string") &&
    typeof state.failures === "number" &&
    HANDOFFS.includes(state.handoff as Handoff) &&
    typeof state.tabOpened === "boolean"
  );
}

function isStoredSubmission(value: unknown): value is WatchedSubmission {
  if (typeof value !== "object" || value === null) return false;
  const submission = value as Record<string, unknown>;
  return (
    typeof submission.id === "number" &&
    (submission.verdict === null || typeof submission.verdict === "string") &&
    typeof submission.passedTestCount === "number" &&
    typeof submission.timeMs === "number" &&
    typeof submission.memoryKb === "number" &&
    typeof submission.url === "string" &&
    submission.url.startsWith("https://codeforces.com/")
  );
}
