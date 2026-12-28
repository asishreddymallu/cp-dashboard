import { z } from "zod";
import { CodeforcesApiError, type CfSubmission, type CodeforcesClient } from "./api";
import { PROBLEM_ID, submissionUrl } from "./problem-id";
import { PENDING_VERDICT, problemId as problemIdOf, problemsOf, toSubmissionRow } from "./rows";
import type { WatchStore } from "./store";
import type { WatchedSubmission, WatchReply } from "./watch-protocol";

/** Submissions read a check: the newest few cover a submit made since the press. */
export const WATCH_PAGE_SIZE = 10;
/** A check's Codeforces call, retries included, ends by then; the route allows longer. */
export const WATCH_BUDGET_MS = 10_000;
/**
 * A submission made this long before the press still counts as made after
 * it: the browser's measure of the time since the press, this server's clock
 * and Codeforces' clock each differ a little. Kept short, so an earlier
 * attempt at the problem isn't taken for the new one.
 */
export const PRESS_ALLOWANCE_S = 5;
/** The longest ago a press can be and still be watched from. */
const MAX_ELAPSED_MS = 24 * 60 * 60_000;

/** A WatchRequest (watch-protocol.ts), as the page sends it. */
const watchRequestSchema = z.object({
  problemId: z.string().regex(PROBLEM_ID),
  since: z.number().int().positive().nullable(),
  elapsedMs: z.number().int().nonnegative().max(MAX_ELAPSED_MS),
});

export interface WatchDeps {
  isOwner: () => Promise<boolean>;
  /** The database and a Codeforces client, or null when the server can't write (no secret key). */
  connect: (() => { store: WatchStore; client: CodeforcesClient }) | null;
  now?: () => number;
}

/**
 * One check of the workspace's verdict watch, for the owner only. Yours is
 * the newest submission to the problem made since the press of Submit: the
 * first check fixes that moment on this server's clock, from how long ago
 * the browser says it was, so a slow or failed first check can't move it.
 * Final verdicts are saved as the sync saves them, so an Accepted counts as
 * solved without waiting for the next sync.
 */
export async function checkSubmission(input: unknown, deps: WatchDeps): Promise<WatchReply> {
  if (!(await deps.isOwner())) return refused("You're signed out. Sign in again to watch for the verdict.");
  const parsed = watchRequestSchema.safeParse(input);
  if (!parsed.success) return refused("That isn't a watch request the dashboard can take.");
  if (!deps.connect) return refused("Watching for verdicts isn't set up: the server has no SUPABASE_SECRET_KEY.");

  const { problemId, elapsedMs } = parsed.data;
  const now = (deps.now ?? Date.now)();
  const since = parsed.data.since ?? Math.floor((now - elapsedMs) / 1000) - PRESS_ALLOWANCE_S;
  const { store, client } = deps.connect();
  const failed = (error: string, retryable: boolean): WatchReply => ({ ok: false, error, retryable, since });

  let handle: string | null;
  try {
    handle = await store.readHandle();
  } catch (error: unknown) {
    const message = describe(error);
    console.error("[watch] couldn't read the Codeforces account:", message);
    return failed(message, true);
  }
  if (handle === null) return failed("There's no Codeforces account to watch: cp_accounts has no 'cf' row.", false);

  let submissions: CfSubmission[];
  try {
    submissions = await client.userStatus(handle, { from: 1, count: WATCH_PAGE_SIZE });
  } catch (error: unknown) {
    const message = describe(error);
    console.error("[watch] Codeforces didn't answer:", message);
    return failed(message, error instanceof CodeforcesApiError ? error.retryable : true);
  }

  const yours = submissions
    .filter((submission) => problemIdOf(submission.problem) === problemId && submission.creationTimeSeconds >= since)
    .sort((a, b) => b.id - a.id);
  const [newest] = yours;
  if (newest === undefined) return { ok: true, handle, since, submission: null, saved: false };

  const saved = await saveFinal(store, yours.filter(judged));
  return { ok: true, handle, since, submission: watched(problemId, newest), saved: saved && judged(newest) };
}

/** Saves the judged submissions, their problems first; false, and logged, when that fails. */
async function saveFinal(store: WatchStore, submissions: readonly CfSubmission[]): Promise<boolean> {
  if (submissions.length === 0) return false;
  try {
    // Each submission's problem must exist first (a foreign key): a new contest's may not be synced.
    await store.insertMissingProblems(problemsOf(submissions));
    await store.upsertSubmissions(submissions.map(toSubmissionRow));
    return true;
  } catch (error: unknown) {
    console.error("[watch] couldn't save the verdict:", describe(error));
    return false;
  }
}

/** Judging is over: not waiting in the queue (no verdict yet), not being tested. */
function judged(submission: CfSubmission): boolean {
  return submission.verdict !== undefined && submission.verdict !== PENDING_VERDICT;
}

function watched(problemId: string, submission: CfSubmission): WatchedSubmission {
  return {
    id: submission.id,
    verdict: submission.verdict ?? null,
    passedTestCount: submission.passedTestCount,
    timeMs: submission.timeConsumedMillis,
    memoryKb: Math.round(submission.memoryConsumedBytes / 1024),
    url: submissionUrl(problemId, submission.id),
    pretests: submission.testset === "PRETESTS",
  };
}

function refused(error: string): WatchReply {
  return { ok: false, error, retryable: false, since: null };
}

function describe(error: unknown): string {
  if (error instanceof CodeforcesApiError) return `Codeforces ${error.message}`;
  return error instanceof Error ? error.message : String(error);
}
