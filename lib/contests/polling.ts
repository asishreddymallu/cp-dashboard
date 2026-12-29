import { contestEnd, contestState } from "./format";
import type { LiveView } from "./live-protocol";

/** While a round runs, the contest view asks every 30 s… */
export const POLL_RUNNING_MS = 30_000;
/** …and after its end, every 60 s while the system tests run… */
export const POLL_AFTER_MS = 60_000;
/** …for at most this long (the server's AFTER_END_MS). */
export const AFTER_END_MS_CLIENT = 4 * 60 * 60_000;

/**
 * How long until the contest view's next poll, or null when there's nothing
 * left to follow: before the round there's nothing to poll (its countdown
 * reloads the page at the start), and once it's finished the table is final.
 */
export function nextPollIn(view: Pick<LiveView, "startAt" | "durationS" | "phase">, now: number): number | null {
  const state = contestState(view, now);
  if (state === "upcoming") return null;
  if (state === "running") return POLL_RUNNING_MS;
  if (view.phase === "FINISHED" || now >= contestEnd(view) + AFTER_END_MS_CLIENT) return null;
  return POLL_AFTER_MS;
}
