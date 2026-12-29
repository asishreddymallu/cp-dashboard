import { contestEnd, contestState } from "./format";
import type { LiveView } from "./live-protocol";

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
 * and brings its problems and standings; otherwise as nextPollIn.
 */
export function firstPollIn(view: PollTimes & Pick<LiveView, "takingPart">, now: number): number | null {
  if (!view.takingPart && contestState(view, now) === "running") return 0;
  return nextPollIn(view, now);
}
