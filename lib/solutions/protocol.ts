import type { LanguageId } from "@/lib/run/languages";

/*
 * Saving an Accepted's code to GitHub: what the workspace sends the
 * solutions route (app/api/solutions) and what it answers. Types only: the
 * page imports this file, and zod stays out of the browser's bundles. The
 * route checks requests with its own schema (save.ts); the page checks
 * replies (lib/workspace/solution-request.ts).
 */

/** The code sent at the press of Submit, for the Accepted the watch found. */
export interface SolutionRequest {
  problemId: string;
  submissionId: number;
  language: LanguageId;
  code: string;
}

/** Where a solution stands. */
export type SolutionState =
  | { status: "committed"; url: string; path: string }
  /**
   * Kept, not committed yet: the next sync tries again. `held` is a verdict
   * still on pretests, which waits for the system tests.
   */
  | { status: "pending"; reason: string; held: boolean }
  /** Never to be committed, and why: the full tests failed it, or a later Accepted is already saved. */
  | { status: "skipped"; reason: string };

export type SolutionReply =
  | {
      ok: true;
      solution: SolutionState;
      /** The problem was in the upsolve queue until this Accepted. */
      clearedFromUpsolve: boolean;
    }
  | {
      ok: false;
      error: string;
      /** Whether asking again may work: the verdict wasn't saved yet, or the connection dropped. */
      retryable: boolean;
    };
