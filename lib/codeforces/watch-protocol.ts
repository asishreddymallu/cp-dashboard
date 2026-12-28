import { PENDING_VERDICT } from "./rows";

/*
 * The workspace's verdict watch: what the page sends the watch route
 * (app/api/submissions/watch) and what it answers. Types only, plus isFinal:
 * the page imports this file, and zod stays out of the browser's bundles.
 * The route checks requests with its own schema (watch.ts); the page checks
 * replies (lib/workspace/watch-request.ts).
 */

/** One check. On the first, at the press of Submit, both marks are null. */
export interface WatchRequest {
  problemId: string;
  /** The newest submission id on the account at the press: later ones to the problem are yours. */
  baseline: number | null;
  /** The press, in epoch seconds by the server's clock: matches by time when the first check failed. */
  since: number | null;
}

export interface WatchedSubmission {
  id: number;
  /** Codeforces' code (OK, WRONG_ANSWER, TESTING…); null while it waits in the queue. */
  verdict: string | null;
  passedTestCount: number;
  timeMs: number;
  memoryKb: number;
  /** The submission's page on Codeforces. */
  url: string;
}

export type WatchReply =
  | {
      ok: true;
      /** The Codeforces handle being watched. */
      handle: string;
      baseline: number | null;
      since: number;
      /** The newest submission to the problem since the press; null until there is one. */
      submission: WatchedSubmission | null;
      /** Its final verdict is saved, so an Accepted already counts as solved. */
      saved: boolean;
    }
  | {
      ok: false;
      error: string;
      /** Whether a later check may work: Codeforces was busy, or the connection dropped. */
      retryable: boolean;
      /** The press, when the server got that far, so the next checks can match by time. */
      since: number | null;
    };

/** A verdict judging won't change: anything but waiting in the queue or being tested. */
export function isFinal({ verdict }: Pick<WatchedSubmission, "verdict">): boolean {
  return verdict !== null && verdict !== PENDING_VERDICT;
}
