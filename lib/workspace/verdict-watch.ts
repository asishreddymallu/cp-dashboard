import { submitPageUrl } from "@/lib/codeforces/problem-id";
import {
  isFinal,
  type WatchedSubmission,
  type WatchReply,
  type WatchRequest,
} from "@/lib/codeforces/watch-protocol";
import { isLanguageId, type LanguageId } from "@/lib/run/languages";
import { MAX_CODE_BYTES } from "@/lib/run/limits";
import type { SolutionReply, SolutionRequest, SolutionState } from "@/lib/solutions/protocol";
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
/** A save to GitHub that didn't get through is tried this many more times, RETRY_AFTER_MS apart. */
export const SAVE_RETRIES = 3;

const KB = 1024;
const MINUTE_MS = 60_000;

/** How the code went to Codeforces' submit page: filled in by the userscript, on the clipboard, or neither. */
export type Handoff = "filled" | "copied" | "not_copied";

export type WatchPhase = "checking" | "judged" | "stopped" | "failed" | "refused";

/** The code Submit sent, kept so an Accepted's code can go to GitHub. */
export interface SentCode {
  language: LanguageId;
  code: string;
}

/** How saving an Accepted's code to GitHub is going (app/api/solutions). */
export type SolutionProgress =
  /** Sent, or about to be: `failures` tries didn't get through yet. */
  | { phase: "saving"; failures: number }
  | { phase: "done"; state: SolutionState; clearedFromUpsolve: boolean }
  /** The save didn't get through, and why: Retry sends it again. */
  | { phase: "failed"; error: string };

/** One Submit's watch for its verdict (docs/DESIGN.md, the verdict bar). */
export interface WatchState {
  problemId: string;
  /** The press of Submit (epoch ms, the browser's clock): every check says how long ago it was. */
  pressedAt: number;
  /** When checking last started: the press, or Check again. Checking stops STOP_AFTER_MS after it. */
  checkingSince: number;
  /** When the last reply came; null when none has since checking started. */
  checkedAt: number | null;
  /** Where matching starts (epoch seconds, the server's clock), once a check has fixed it. */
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
  /** Why a later press of Submit sent nothing, shown on this watch rather than replacing it. */
  notice: string | null;
  handoff: Handoff;
  /** Whether the submit page opened in a new tab; a blocked tab leaves a link to it. */
  tabOpened: boolean;
  /** The code pressed Submit with; null for a press that sent nothing. */
  sent: SentCode | null;
  /** Saving an Accepted's code to GitHub; null until there's an Accepted to save. */
  solution: SolutionProgress | null;
}

/** What the verdict bar shows (components/workspace/verdict-bar.tsx). */
export interface VerdictBarView {
  /** pending: the accent bar with its spinner; ok and bad: a verdict chip; neutral: words only. */
  tone: "pending" | Tone;
  title: string;
  /** What the pending layer says, also while a verdict replaces it, so the two can cross-fade. */
  progress: string;
  /** What happened, or what to do next. */
  detail: string | null;
  /** Time and memory as Codeforces gives them. */
  stats: string | null;
  link: { href: string; label: string } | null;
  /** A quiet note at the bar's end: whose submissions are watched, a retry, or a refused press. */
  note: string | null;
  checkAgain: boolean;
  /** Where the code goes on Accepted, and then where it went. */
  solution: SolutionLine | null;
}

/** The verdict bar's line about GitHub and the upsolve queue. */
export interface SolutionLine {
  /** The commit, once saved. */
  link: { href: string; label: string } | null;
  text: string | null;
  /** Offers Retry: the save didn't get through, or GitHub refused it for now. */
  retry: boolean;
}

/** Why Submit can't send this code, or null when it can. */
export function submitRefusal(code: string): string | null {
  if (code.trim() === "") return "There's no code to submit yet.";
  if (new TextEncoder().encode(code).length > MAX_CODE_BYTES) {
    return `Your code is over ${MAX_CODE_BYTES / KB} KB, Codeforces' limit.`;
  }
  return null;
}

export function startWatch(
  problemId: string,
  now: number,
  handoff: Handoff,
  tabOpened: boolean,
  sent: SentCode | null = null,
): WatchState {
  return {
    problemId,
    pressedAt: now,
    checkingSince: now,
    checkedAt: null,
    since: null,
    handle: null,
    submission: null,
    saved: false,
    phase: "checking",
    error: null,
    failures: 0,
    notice: null,
    handoff,
    tabOpened,
    sent,
    solution: null,
  };
}

/** Submit pressed with nothing it can send: the bar says why, and nothing is watched. */
export function refuseSubmit(problemId: string, now: number, reason: string): WatchState {
  return { ...startWatch(problemId, now, "copied", false), phase: "refused", error: reason };
}

/**
 * Submit pressed with nothing it can send, while `current` may be checking a
 * real submission: that watch keeps going with a note; otherwise the bar
 * just says why nothing was sent.
 */
export function refuseOrNote(current: WatchState | null, problemId: string, now: number, reason: string): WatchState {
  return current?.phase === "checking" ? { ...current, notice: reason } : refuseSubmit(problemId, now, reason);
}

/** The clipboard answers after the press: records how the code went. */
export function withHandoff(state: WatchState, handoff: Handoff): WatchState {
  return { ...state, handoff };
}

/** The next check, as the page sends it: until a check fixes `since`, the time since the press. */
export function watchRequest(state: WatchState, now: number): WatchRequest {
  return { problemId: state.problemId, since: state.since, elapsedMs: Math.max(0, Math.round(now - state.pressedAt)) };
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

/** Starts checking again, from now, for the same press. */
export function checkAgain(state: WatchState, now: number): WatchState {
  return { ...state, phase: "checking", checkingSince: now, checkedAt: null, error: null, failures: 0, notice: null };
}

export function stopChecking(state: WatchState): WatchState {
  return state.phase === "checking" ? { ...state, phase: "stopped" } : state;
}

export function isOverdue(state: WatchState, now: number): boolean {
  return state.phase === "checking" && now - state.checkingSince >= STOP_AFTER_MS;
}

/**
 * Whether the watch owes GitHub a save: an Accepted to code Submit sent,
 * not saved yet, nor given up on.
 */
export function wantsSave(state: WatchState): boolean {
  return (
    state.phase === "judged" &&
    state.submission?.verdict === "OK" &&
    state.sent !== null &&
    (state.solution === null || state.solution.phase === "saving")
  );
}

/** The save as the page sends it; null when the watch owes none. */
export function solutionRequest(state: WatchState): SolutionRequest | null {
  if (!wantsSave(state) || state.sent === null || state.submission === null) return null;
  return {
    problemId: state.problemId,
    submissionId: state.submission.id,
    language: state.sent.language,
    code: state.sent.code,
  };
}

/** How long to wait before the save goes: at once, or RETRY_AFTER_MS after one that didn't get through. */
export function saveDelay(state: WatchState): number {
  return state.solution?.phase === "saving" && state.solution.failures > 0 ? RETRY_AFTER_MS : 0;
}

export function startSaving(state: WatchState): WatchState {
  return state.solution?.phase === "saving" ? state : { ...state, solution: { phase: "saving", failures: 0 } };
}

export function applySolutionReply(state: WatchState, reply: SolutionReply): WatchState {
  if (reply.ok) {
    return { ...state, solution: { phase: "done", state: reply.solution, clearedFromUpsolve: reply.clearedFromUpsolve } };
  }
  const failures = state.solution?.phase === "saving" ? state.solution.failures : 0;
  if (reply.retryable && failures < SAVE_RETRIES) {
    return { ...state, solution: { phase: "saving", failures: failures + 1 } };
  }
  return { ...state, solution: { phase: "failed", error: reply.error } };
}

/** Retry: the save goes again, as if for the first time. */
export function retrySave(state: WatchState): WatchState {
  const done = state.solution?.phase === "done" ? state.solution.state : null;
  const retryable = state.solution?.phase === "failed" || (done?.status === "pending" && !done.held);
  return retryable ? { ...state, solution: { phase: "saving", failures: 0 } } : state;
}

/**
 * How long after the last reply the next check goes, or null when none is
 * due: at once to start, every 3 s for two minutes, then every 10 s, and 6 s
 * after a failure. One check is out at a time (watch-store.ts).
 */
export function nextCheckIn(state: WatchState): number | null {
  if (state.phase !== "checking") return null;
  if (state.failures > 0) return RETRY_AFTER_MS;
  if (state.checkedAt === null) return 0;
  return state.checkedAt - state.checkingSince < SLOW_AFTER_MS ? CHECK_EVERY_MS : CHECK_SLOWLY_EVERY_MS;
}

export function barView(state: WatchState): VerdictBarView {
  const quiet = { progress: progressOf(state), stats: null, note: null, checkAgain: false, solution: null };
  switch (state.phase) {
    case "checking":
      return checkingView(state);
    case "judged":
      return state.submission ? judgedView(state, state.submission) : checkingView(state);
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
      if (state.notice !== null) return `Not submitted: ${state.notice}`;
      if (state.submission === null) return "Waiting for verdict";
      return state.submission.verdict === null ? "In queue" : "Testing";
    case "judged": {
      const { title, detail } = barView(state);
      const said = detail === SOLVED ? `${title}. ${SOLVED}` : title;
      const saved = state.solution?.phase === "done" && state.solution.state.status === "committed";
      return saved ? `${said} Saved to GitHub.` : said;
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
  if (wantsSave(value)) return value;
  return value.phase === "checking" && !isOverdue(value, now) ? value : null;
}

/** Whether the tab should keep the watch through a reload: it's checking, or owes GitHub a save. */
export function worthKeeping(state: WatchState): boolean {
  return state.phase === "checking" || wantsSave(state);
}

const SOLVED = "Marked solved.";

function checkingView(state: WatchState): VerdictBarView {
  const { submission } = state;
  const view = {
    tone: "pending" as const,
    progress: progressOf(state),
    stats: null,
    note: noteOf(state),
    checkAgain: false,
    solution: state.sent === null ? null : PROMISE,
  };
  if (submission === null) {
    const link = state.tabOpened ? null : { href: submitPageUrl(state.problemId), label: "Open the submit page" };
    return { ...view, title: view.progress, detail: handoffDetail(state), link };
  }
  return { ...view, title: view.progress, detail: null, link: submissionLink(submission) };
}

function judgedView(state: WatchState, submission: WatchedSubmission): VerdictBarView {
  const { tone, label } = submissionVerdict(submission.verdict ?? "", submission.passedTestCount, submission.pretests);
  const compileError = submission.verdict === "COMPILATION_ERROR";
  let detail: string | null = null;
  if (!state.saved) detail = "Not saved yet: the next sync saves it.";
  else if (submission.verdict === "OK" && submission.pretests) detail = "The full tests run after the round.";
  else if (submission.verdict === "OK") detail = SOLVED;
  else if (compileError) detail = "Codeforces shows the compiler's message on the submission's page.";
  return {
    tone,
    title: label,
    progress: progressOf(state),
    detail,
    stats: compileError ? null : `${submission.timeMs} ms · ${submission.memoryKb} KB`,
    link: submissionLink(submission),
    note: null,
    checkAgain: false,
    solution: submission.verdict === "OK" ? solutionLine(state) : null,
  };
}

/** The mockup's promise while waiting: what an Accepted brings. */
const PROMISE: SolutionLine = { link: null, text: "On Accepted: saved to GitHub, cleared from upsolve", retry: false };

/** Where an Accepted's code went; null when Submit sent none (a watch from before milestone 6b). */
function solutionLine({ sent, solution }: WatchState): SolutionLine | null {
  if (sent === null) return null;
  if (solution === null || solution.phase === "saving") {
    const again = solution !== null && solution.failures > 0 ? " Trying again." : "";
    return { link: null, text: `Saving to GitHub…${again}`, retry: false };
  }
  if (solution.phase === "failed") return { link: null, text: `Not saved to GitHub: ${solution.error}`, retry: true };

  const cleared = solution.clearedFromUpsolve ? "cleared from upsolve" : null;
  const { state } = solution;
  if (state.status === "committed") {
    return { link: { href: state.url, label: "Saved to GitHub" }, text: cleared, retry: false };
  }
  if (state.status === "skipped") return { link: null, text: `Not saved to GitHub: ${state.reason}`, retry: false };
  if (state.held) {
    return { link: null, text: ["Saved to GitHub after the system tests", cleared].filter(Boolean).join(" · "), retry: false };
  }
  return { link: null, text: `Not on GitHub yet: ${state.reason}`, retry: true };
}

/** What the pending bar says: waiting, "In queue", then "Testing on test 4", the test one past those passed. */
function progressOf({ phase, submission }: WatchState): string {
  if (submission === null) return "Waiting for verdict";
  if (submission.verdict === null) return "In queue";
  const tests = submission.pretests ? "pretest" : "test";
  // Once judged, the pending layer only fades out: no test number to get wrong.
  if (phase !== "checking") return submission.pretests ? "Testing on pretests" : "Testing";
  return `Testing on ${tests} ${submission.passedTestCount + 1}`;
}

function noteOf(state: WatchState): string | null {
  if (state.notice !== null) return `Not submitted: ${state.notice}`;
  if (state.failures > 0) return `Trying again: ${state.error ?? "the last check failed"}`;
  return state.handle ? `Watching ${state.handle} on Codeforces` : null;
}

function stoppedDetail({ submission, handle, failures, error }: WatchState): string {
  const minutes = STOP_AFTER_MS / MINUTE_MS;
  if (failures > 0) return `The checks kept failing, last with: ${error ?? "no reply"}`;
  if (submission !== null) {
    const step = submission.verdict === null ? "in queue" : `testing on ${submission.pretests ? "pretest" : "test"} ${submission.passedTestCount + 1}`;
    return `Still ${step} after ${minutes} minutes.`;
  }
  return `No submission to this problem from ${handle ?? "your account"} in ${minutes} minutes.`;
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
    typeof state.pressedAt === "number" &&
    typeof state.checkingSince === "number" &&
    isNumberOrNull(state.checkedAt) &&
    isNumberOrNull(state.since) &&
    (state.handle === null || typeof state.handle === "string") &&
    (state.submission === null || isStoredSubmission(state.submission)) &&
    typeof state.saved === "boolean" &&
    PHASES.includes(state.phase as WatchPhase) &&
    (state.error === null || typeof state.error === "string") &&
    typeof state.failures === "number" &&
    (state.notice === null || typeof state.notice === "string") &&
    HANDOFFS.includes(state.handoff as Handoff) &&
    typeof state.tabOpened === "boolean" &&
    (state.sent === null || isSentCode(state.sent)) &&
    (state.solution === null || isSolutionProgress(state.solution))
  );
}

function isSentCode(value: unknown): value is SentCode {
  if (typeof value !== "object" || value === null) return false;
  const sent = value as Record<string, unknown>;
  return isLanguageId(sent.language) && typeof sent.code === "string";
}

/**
 * A save in progress as session storage gave it back. Only "saving" is ever
 * kept (worthKeeping): a finished save has nothing left to resume.
 */
function isSolutionProgress(value: unknown): value is SolutionProgress {
  if (typeof value !== "object" || value === null) return false;
  const progress = value as Record<string, unknown>;
  return progress.phase === "saving" && typeof progress.failures === "number";
}

function isNumberOrNull(value: unknown): boolean {
  return value === null || typeof value === "number";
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
    submission.url.startsWith("https://codeforces.com/") &&
    typeof submission.pretests === "boolean"
  );
}
