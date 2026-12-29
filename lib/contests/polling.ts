import { contestEnd, contestState } from "./format";
import type { LiveView } from "./live-protocol";
import { SETTLE_AFTER_MS } from "./settling";

/** While a round runs, the contest view asks every 30 s… */
export const POLL_RUNNING_MS = 30_000;
/** …and after its end, every 60 s while the system tests run… */
export const POLL_AFTER_MS = 60_000;
/** …for at most this long (the server's AFTER_END_MS). */
export const AFTER_END_MS_CLIENT = 4 * 60 * 60_000;
/** A view opened before the round asks this long after its start, when Codeforces has the round going. */
export const START_GRACE_MS = 10_000;
/** A round further off is looked at again after this long: a browser timer can't wait weeks. */
export const POLL_UPCOMING_MAX_MS = 60 * 60_000;

type PollTimes = Pick<LiveView, "startAt" | "durationS" | "phase">;

/** What the poll schedule reads of a view. */
export type PollView = PollTimes & Pick<LiveView, "takingPart" | "problems" | "standings">;

/**
 * How long until the contest view's next poll, or null when there's nothing
 * left to follow. A view opened before the round asks just after its start,
 * so the problems and standings come without a reload; once the round is
 * finished the table is final.
 */
export function nextPollIn(view: PollTimes, now: number): number | null {
  const state = contestState(view, now);
  if (state === "upcoming") return Math.min(view.startAt - now + START_GRACE_MS, POLL_UPCOMING_MAX_MS);
  if (state === "running") return POLL_RUNNING_MS;
  if (view.phase === "FINISHED" || now >= contestEnd(view) + AFTER_END_MS_CLIENT) return null;
  return POLL_AFTER_MS;
}

/**
 * The first poll after the view opens: at once for a running round you
 * aren't in yet, as opening its view makes it yours (the server records it)
 * and brings its problems and standings; at once for a round that's over,
 * that you were in, whose problems or final table the view doesn't have yet,
 * or whose table is due its settling read, 2 days after the round's end (the
 * server reads them, which a finished round's view otherwise never asks for);
 * otherwise as nextPollIn.
 */
export function firstPollIn(view: PollView, now: number): number | null {
  const state = contestState(view, now);
  if (state === "running" && !view.takingPart) return 0;
  if (state === "over" && view.takingPart && readIsDue(view, now)) return 0;
  return nextPollIn(view, now);
}

/** A round that's over has something the server would read: problems, the table, or its settling read. */
function readIsDue(view: PollView, now: number): boolean {
  if (view.problems.length === 0 || view.standings === null || !view.standings.final) return true;
  return !view.standings.settled && now >= contestEnd(view) + SETTLE_AFTER_MS;
}

/**
 * How long until the next poll once one has gone: nextPollIn's wait, or while
 * a first read is still owed (the tab was hidden or a verdict watch was
 * checking when it came due) a retry every 30 s.
 */
export function pollWait(view: PollView, now: number, readOwed: boolean): number | null {
  return nextPollIn(view, now) ?? (readOwed ? POLL_RUNNING_MS : null);
}
