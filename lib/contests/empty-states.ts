import type { ContestState } from "./format";

/**
 * What the Problems card says while it has none to list, by where the round
 * stands and whether the contest view is reading them from Codeforces right
 * now. A finished round's problems aren't "waiting for the start".
 */
export function problemsEmptyText(state: ContestState, reading: boolean): string {
  if (state === "upcoming") return "The problems show once the round starts and Codeforces lists them.";
  if (reading) return "Reading the round's problems from Codeforces…";
  return state === "running"
    ? "The problems show once Codeforces' standings have been read, within a few minutes."
    : "The round's problems appear after the next sync.";
}

/** What the friends' standings card says while it has no table, by where the round stands. */
export function standingsEmptyText(takingPart: boolean, state: ContestState, reading: boolean): string {
  if (!takingPart) {
    return "The standings show for rounds you take part in: register on Codeforces, submit to it, or open this view while it runs.";
  }
  if (state === "upcoming") return "The standings show once the round starts.";
  if (reading) return "Reading the standings from Codeforces…";
  return state === "running"
    ? "The standings show once they have been read, within a few minutes."
    : "Final standings appear after the next sync.";
}
