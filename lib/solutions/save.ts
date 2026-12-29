import { z } from "zod";
import { PROBLEM_ID } from "@/lib/codeforces/problem-id";
import { PENDING_VERDICT } from "@/lib/codeforces/rows";
import { GitHubApiError, type SolutionsRepo } from "@/lib/github/solutions-repo";
import { LANGUAGE_IDS, LANGUAGES, type LanguageId } from "@/lib/run/languages";
import { MAX_CODE_BYTES } from "@/lib/run/limits";
import { wasInUpsolveQueue } from "@/lib/upsolve/queue";
import { commitMessage, languageMatches, recordedSubmissionId, solutionFile, solutionPath } from "./file";
import type { PendingWait, SolutionReply, SolutionState } from "./protocol";
import type { SolutionsStore, StoredSolution, StoredSubmission } from "./store";

/** A commit's lease: it outlives the route's 60 s limit, so a killed commit's lease frees itself. */
export const CLAIM_MS = 90_000;
/** Pending solutions one sync commits at most. */
export const SYNC_COMMITS = 3;
/** The sync starts another commit only with this much of its time left: four GitHub calls of 10 s. */
export const COMMIT_TIME_MS = 40_000;
/** A solution whose verdict hasn't reached the database a day later is given up on. */
export const GIVE_UP_AFTER_MS = 24 * 60 * 60_000;

/** Why a pending solution waits: its Accepted is still on pretests. */
export const HELD_REASON = "Waiting for the system tests: an Accepted on pretests isn't final yet.";
/** Why a pending solution waits: its verdict isn't in the database yet. */
export const WAITING_REASON = "Waiting for the verdict: the next sync brings it, then commits the code.";
export const PUBLIC_REASON =
  "The solutions repo is public, so nothing is committed to it: make it private (Codeforces forbids publishing code during a round), and the next sync saves it.";
const BUSY_REASON = "Saving to GitHub now, in another tab or the sync.";
const NOT_SET = "set GITHUB_SOLUTIONS_TOKEN and GITHUB_SOLUTIONS_REPO";

/** Why solutions wait while the repo isn't set up; `problem` names what's missing or malformed. */
export function setupReason(problem: string = NOT_SET): string {
  return `Saving to GitHub isn't set up: ${problem}. The next sync saves it once that's fixed.`;
}

const requestSchema = z.object({
  problemId: z.string().regex(PROBLEM_ID),
  submissionId: z.number().int().positive(),
  language: z.enum(LANGUAGE_IDS),
  code: z
    .string()
    .refine((code) => code.trim() !== "", "empty")
    .refine((code) => new TextEncoder().encode(code).length <= MAX_CODE_BYTES, "too long"),
});

export interface CommitDeps {
  store: SolutionsStore;
  /** The solutions repo, or null while the GitHub settings are missing or malformed. */
  repo: SolutionsRepo | null;
  /** What's wrong with the GitHub settings, when repo is null. */
  setupProblem?: string;
  now?: () => number;
}

export interface SaveDeps {
  isOwner: () => Promise<boolean>;
  /** The database and the repo, or null when the server can't write (no secret key). */
  connect: (() => Omit<CommitDeps, "now">) | null;
  now?: () => number;
}

/**
 * Keeps the code Submit sent for a submission the workspace's watch found,
 * for the owner only, then commits it to the solutions repo when it can.
 * The code is kept even before the verdict reaches the database (the watch
 * may not have saved it, or it may still be in the queue): the commit checks
 * the submission, and waits for it, so the sync can finish the job.
 */
export async function saveSolution(input: unknown, deps: SaveDeps): Promise<SolutionReply> {
  if (!(await deps.isOwner())) return refused("You're signed out. Sign in again to save the solution.");
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) return refused("That isn't a solution the dashboard can save.");
  if (!deps.connect) return refused("Saving solutions isn't set up: the server has no SUPABASE_SECRET_KEY.");

  const { problemId, submissionId, language, code } = parsed.data;
  const connection = deps.connect();
  const { store } = connection;
  let submission: StoredSubmission | null;
  try {
    submission = await store.readSubmission(submissionId);
    const refusal = submission === null ? null : refusalFor(submissionId, submission, problemId, language, true);
    if (refusal !== null) return refused(refusal);
    await store.addPending({ submissionId, problemId, language, code });
  } catch (error: unknown) {
    const message = describe(error);
    console.error(`[solutions] couldn't keep submission ${submissionId}:`, message);
    return { ok: false, error: message, retryable: true };
  }

  const cleared = submission?.verdict === "OK" ? await clearedFromQueue(store, problemId, submission.submittedAt) : false;
  const solution = await commitSolution(submissionId, { ...connection, now: deps.now });
  return { ok: true, solution, clearedFromUpsolve: cleared };
}

/**
 * Why the code can't be this submission's solution, or null when it can: a
 * submission to another problem, judged in another language, or with a
 * verdict other than Accepted (a verdict still being judged passes only while
 * `pendingIsFine`, when the code is first kept).
 */
function refusalFor(
  submissionId: number,
  submission: StoredSubmission,
  problemId: string,
  language: LanguageId,
  pendingIsFine: boolean,
): string | null {
  if (submission.problemId !== problemId) return `Submission ${submissionId} is to ${submission.problemId}, not ${problemId}.`;
  const judging = submission.verdict === PENDING_VERDICT;
  if (submission.verdict !== "OK" && !(judging && pendingIsFine)) {
    return `Submission ${submissionId} isn't an Accepted: Codeforces judged it ${submission.verdict}.`;
  }
  if (!languageMatches(language, submission.language)) {
    return `Codeforces judged it as ${submission.language}, but the workspace sent ${LANGUAGES[language].label}, so its code isn't saved.`;
  }
  return null;
}

/** Whether the Accepted took the problem off the upsolve queue; false when that can't be read. */
async function clearedFromQueue(store: SolutionsStore, problemId: string, acceptedAt: string): Promise<boolean> {
  try {
    const [attempts, dismissedAt] = await Promise.all([store.readAttempts(problemId), store.readDismissal(problemId)]);
    return wasInUpsolveQueue(attempts, dismissedAt, acceptedAt);
  } catch (error: unknown) {
    console.error(`[solutions] couldn't tell whether ${problemId} left the upsolve queue:`, describe(error));
    return false;
  }
}

/**
 * Commits one pending solution, when its lease can be taken: the page's save
 * and the sync both come through here. A file that already holds this
 * submission's code is recorded, not committed again; one holding a later
 * Accepted is left alone. Anything that fails keeps the solution pending.
 */
export async function commitSolution(submissionId: number, deps: CommitDeps): Promise<SolutionState> {
  const now = deps.now ?? Date.now;
  const at = now();

  let solution: StoredSolution | null;
  try {
    solution = await deps.store.claim(submissionId, iso(at), iso(at + CLAIM_MS));
    if (solution === null) {
      const current = await deps.store.readSolution(submissionId);
      return current && current.status !== "pending" ? stateOf(current) : pending(BUSY_REASON, "busy");
    }
  } catch (error: unknown) {
    const message = describe(error);
    console.error(`[solutions] couldn't take submission ${submissionId}:`, message);
    return pending(message, "retry");
  }

  try {
    return await commitClaimed(solution, { ...deps, now });
  } catch (error: unknown) {
    const message = describe(error);
    console.error(`[solutions] couldn't save submission ${submissionId} to GitHub:`, message);
    await deps.store.release(submissionId, message, solution.attempts + 1).catch((releaseError: unknown) => {
      // Harmless: the lease runs out on its own after CLAIM_MS.
      console.error(`[solutions] couldn't give submission ${submissionId} back:`, describe(releaseError));
    });
    return pending(message, "retry");
  }
}

async function commitClaimed(solution: StoredSolution, deps: CommitDeps & { now: () => number }): Promise<SolutionState> {
  const { store, repo, now } = deps;
  const { submissionId, problemId, language } = solution;
  // Every try counts, so the sync's few slots go round the waiting solutions in turn.
  const wait = async (reason: string, why: PendingWait): Promise<SolutionState> => {
    await store.release(submissionId, reason, solution.attempts + 1);
    return pending(reason, why);
  };

  const submission = await store.readSubmission(submissionId);
  if (submission === null || submission.verdict === PENDING_VERDICT) {
    if (now() - Date.parse(solution.createdAt) > GIVE_UP_AFTER_MS) {
      return skip(store, submissionId, `Codeforces hasn't judged submission ${submissionId} in a day, so it isn't saved.`);
    }
    return wait(WAITING_REASON, "verdict");
  }
  const refusal = refusalFor(submissionId, submission, problemId, language, false);
  if (refusal !== null) return skip(store, submissionId, refusal);
  if (submission.judgedOnPretests) return wait(HELD_REASON, "tests");
  if (repo === null) return wait(setupReason(deps.setupProblem), "retry");
  if (!(await repo.isPrivate())) return wait(PUBLIC_REASON, "retry");

  const path = solutionPath(problemId, language);
  const existing = await repo.readFile(path);
  const recorded = existing ? recordedSubmissionId(existing.text) : null;
  if (recorded !== null && recorded > submissionId) {
    return skip(store, submissionId, `A later Accepted is already saved at ${path}.`);
  }
  if (recorded === submissionId) {
    // Committed before, but the record was lost: record the commit that names this submission.
    const commit = await repo.findCommit(path, submissionId);
    if (commit) return record(store, submissionId, path, commit, now);
  }

  const problem = (await store.readProblem(problemId)) ?? { name: problemId, rating: null, tags: [] };
  const details = {
    problemId,
    name: problem.name,
    rating: problem.rating,
    tags: problem.tags,
    submissionId,
    timeMs: submission.timeMs,
    memoryKb: submission.memoryKb,
    codeforcesLanguage: submission.language,
    submittedAt: submission.submittedAt,
    language,
    code: solution.code,
  };
  const commit = await repo.writeFile(path, solutionFile(details), commitMessage(details), existing?.sha ?? null);
  return record(store, submissionId, path, commit, now);
}

async function record(
  store: SolutionsStore,
  submissionId: number,
  path: string,
  commit: { sha: string; url: string },
  now: () => number,
): Promise<SolutionState> {
  await store.markCommitted(submissionId, { path, sha: commit.sha, url: commit.url, at: iso(now()) });
  return { status: "committed", url: commit.url, path };
}

async function skip(store: SolutionsStore, submissionId: number, reason: string): Promise<SolutionState> {
  await store.markSkipped(submissionId, reason);
  return { status: "skipped", reason };
}

export interface PendingDeps extends CommitDeps {
  /** Epoch ms by which the run must be over: a commit starts only with COMMIT_TIME_MS left. */
  deadline: number;
}

/**
 * The sync's retry: commits a few pending solutions a run, the least-tried
 * first, while time allows. Returns how many it committed; failures are
 * logged and left pending, so the sync's own result never depends on GitHub.
 */
export async function commitPendingSolutions(deps: PendingDeps): Promise<number> {
  const now = deps.now ?? Date.now;
  let waiting: number[];
  try {
    waiting = await deps.store.listPending(SYNC_COMMITS);
  } catch (error: unknown) {
    console.error("[solutions] couldn't list the pending solutions:", describe(error));
    return 0;
  }

  let committed = 0;
  for (const submissionId of waiting) {
    if (now() + COMMIT_TIME_MS > deps.deadline) break;
    const state = await commitSolution(submissionId, deps);
    if (state.status === "committed") committed += 1;
  }
  return committed;
}

/** A finished row's state as the page shows it. */
function stateOf(solution: StoredSolution): SolutionState {
  if (solution.status === "committed" && solution.commitUrl && solution.githubPath) {
    return { status: "committed", url: solution.commitUrl, path: solution.githubPath };
  }
  return { status: "skipped", reason: solution.lastError ?? "It isn't saved." };
}

function pending(reason: string, wait: PendingWait): SolutionState {
  return { status: "pending", reason, wait };
}

function refused(error: string): SolutionReply {
  return { ok: false, error, retryable: false };
}

function describe(error: unknown): string {
  if (error instanceof GitHubApiError) return error.message;
  return error instanceof Error ? error.message : String(error);
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}
