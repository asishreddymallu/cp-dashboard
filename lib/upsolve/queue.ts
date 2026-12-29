/** A problem stays on the upsolve queue this long after its last wrong attempt. */
export const UPSOLVE_WINDOW_DAYS = 60;
/** Today's card shows this many problems before "Show all" (Miller's law). */
export const UPSOLVE_SHOWN = 7;
/** Verdicts that aren't a real try at the problem, as in cp_problem_attempts. */
const NOT_TRIES: ReadonlySet<string> = new Set(["COMPILATION_ERROR", "SKIPPED", "TESTING"]);
const DAY_MS = 86_400_000;

export interface Attempt {
  verdict: string;
  /** ISO time. */
  submittedAt: string;
  /** Made in a round that hasn't finished: the queue holds it until the round's system tests end. */
  held?: boolean;
}

/**
 * Whether the problem was on the upsolve queue just before an Accepted at
 * `acceptedAt`: the cp_upsolve_queue view's rule (its migration), asked of
 * the attempts made before it. The verdict bar then says the Accepted
 * cleared it.
 */
export function wasInUpsolveQueue(
  attempts: readonly Attempt[],
  dismissedAt: string | null,
  acceptedAt: string,
): boolean {
  const before = Date.parse(acceptedAt);
  const tries = attempts.filter(
    (attempt) => !attempt.held && !NOT_TRIES.has(attempt.verdict) && Date.parse(attempt.submittedAt) < before,
  );
  if (tries.length === 0 || tries.some((attempt) => attempt.verdict === "OK")) return false;

  const last = Math.max(...tries.map((attempt) => Date.parse(attempt.submittedAt)));
  const inWindow = last > before - UPSOLVE_WINDOW_DAYS * DAY_MS;
  return inWindow && (dismissedAt === null || last > Date.parse(dismissedAt));
}
