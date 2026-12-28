import { z } from "zod";
import { CodeforcesApiError, type CfSubmission, type CodeforcesClient } from "./api";
import { PROBLEM_ID, submissionUrl } from "./problem-id";
import { PENDING_VERDICT, problemId as problemIdOf, problemsOf, toSubmissionRow } from "./rows";
import type { WatchStore } from "./store";
import type { WatchedSubmission, WatchReply } from "./watch-protocol";

/** Submissions read a check: the newest few cover a submit made since the last one. */
export const WATCH_PAGE_SIZE = 10;
/** A check's Codeforces call, retries included, ends by then; the route allows longer. */
export const WATCH_BUDGET_MS = 10_000;
/** Matching by time, a submission this long before the press still counts: clocks differ. */
export const SINCE_SLACK_S = 30;

/** A WatchRequest (watch-protocol.ts), as the page sends it. */
const watchRequestSchema = z
  .object({
    problemId: z.string().regex(PROBLEM_ID),
    baseline: z.number().int().nonnegative().nullable(),
    since: z.number().int().positive().nullable(),
  })
  // A baseline comes from a check that also fixed the time of the press.
  .refine((request) => request.baseline === null || request.since !== null);

export interface WatchDeps {
  isOwner: () => Promise<boolean>;
  /** The database and a Codeforces client, or null when the server can't write (no secret key). */
  connect: (() => { store: WatchStore; client: CodeforcesClient }) | null;
  now?: () => number;
}

/**
 * One check of the workspace's verdict watch, for the owner only. The first
 * check, at the press of Submit, notes the newest submission on the account;
 * each later one finds the newest submission to the problem since then. Final
 * verdicts are saved as the sync saves them, so an Accepted counts as solved
 * without waiting for the next sync.
 */
export async function checkSubmission(input: unknown, deps: WatchDeps): Promise<WatchReply> {
  if (!(await deps.isOwner())) return refused("You're signed out. Sign in again to watch for the verdict.");
  const parsed = watchRequestSchema.safeParse(input);
  if (!parsed.success) return refused("That isn't a watch request the dashboard can take.");
  if (!deps.connect) return refused("Watching for verdicts isn't set up: the server has no SUPABASE_SECRET_KEY.");

  const { problemId, baseline } = parsed.data;
  const first = parsed.data.since === null;
  const since = parsed.data.since ?? Math.floor((deps.now ?? Date.now)() / 1000);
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

  if (first) {
    const newest = submissions.reduce((max, submission) => Math.max(max, submission.id), 0);
    return { ok: true, handle, baseline: newest, since, submission: null, saved: false };
  }

  const yours = submissions
    .filter((submission) => problemIdOf(submission.problem) === problemId)
    .filter((submission) =>
      baseline === null ? submission.creationTimeSeconds >= since - SINCE_SLACK_S : submission.id > baseline,
    )
    .sort((a, b) => b.id - a.id);
  const [newest] = yours;
  if (newest === undefined) return { ok: true, handle, baseline, since, submission: null, saved: false };

  const saved = await saveFinal(store, yours.filter(judged));
  return { ok: true, handle, baseline, since, submission: watched(problemId, newest), saved: saved && judged(newest) };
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
  };
}

function refused(error: string): WatchReply {
  return { ok: false, error, retryable: false, since: null };
}

function describe(error: unknown): string {
  if (error instanceof CodeforcesApiError) return `Codeforces ${error.message}`;
  return error instanceof Error ? error.message : String(error);
}
