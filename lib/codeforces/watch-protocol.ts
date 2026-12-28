import { PENDING_VERDICT } from "./rows";

/*
 * The workspace's verdict watch: what the page sends the watch route
 * (app/api/submissions/watch) and what it answers. Types only, plus isFinal:
 * the page imports this file, and zod stays out of the browser's bundles.
 * The route checks requests with its own schema (watch.ts); the page checks
 * replies (lib/workspace/watch-request.ts).
 */

/** One check of the watch Submit started. */
export interface WatchRequest {
  problemId: string;
  /** Where matching starts, in epoch seconds by the server's clock; null until a check has fixed it. */
  since: number | null;
  /** How long ago Submit was pressed, by the browser's clock: the server fixes `since` from it. */
  elapsedMs: number;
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
  /** Judged on pretests only: a live round's verdict, before the full tests run. */
  pretests: boolean;
}

export type WatchReply =
  | {
      ok: true;
      /** The Codeforces handle being watched. */
      handle: string;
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
      /** Where matching starts, when the server got that far. */
      since: number | null;
    };

/** A verdict judging won't change: anything but waiting in the queue or being tested. */
export function isFinal({ verdict }: Pick<WatchedSubmission, "verdict">): boolean {
  return verdict !== null && verdict !== PENDING_VERDICT;
}
