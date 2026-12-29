import type { LanguageId } from "@/lib/run/languages";

/*
 * Saving an Accepted's code to GitHub: what the workspace sends the
 * solutions route (app/api/solutions) and what it answers. Types only: the
 * page imports this file, and zod stays out of the browser's bundles. The
 * route checks requests with its own schema (save.ts); the page checks
 * replies (lib/workspace/solution-request.ts).
 */

/** The code sent at the press of Submit, for the submission the watch found. */
export interface SolutionRequest {
  problemId: string;
  submissionId: number;
  language: LanguageId;
  code: string;
}

/** Why a kept solution isn't on GitHub yet. */
export type PendingWait =
  /** Its Accepted is on pretests: it waits for the system tests. */
  | "tests"
  /** Its verdict isn't in the database yet, or is still being judged: the next sync brings it. */
  | "verdict"
  /** Another request, in another tab or the sync, is committing it right now: ask again shortly. */
  | "busy"
  /** GitHub failed, or isn't set up: the next sync tries again, and so does Retry. */
  | "retry";

/** Where a solution stands. */
export type SolutionState =
  | { status: "committed"; url: string; path: string }
  /** Kept on the server, not committed yet. */
  | { status: "pending"; reason: string; wait: PendingWait }
  /** Never to be committed, and why: it isn't an Accepted, or a later Accepted is already saved. */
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
      /** Whether asking again may work: the connection dropped, or the database was busy. */
      retryable: boolean;
    };
