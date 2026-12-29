import { z } from "zod";
import { PROBLEM_ID } from "@/lib/codeforces/problem-id";
import { GitHubApiError, type SolutionsRepo } from "@/lib/github/solutions-repo";
import { LANGUAGE_IDS, LANGUAGES } from "@/lib/run/languages";
import { MAX_CODE_BYTES } from "@/lib/run/limits";
import { wasInUpsolveQueue } from "@/lib/upsolve/queue";
import { commitMessage, languageMatches, recordedSubmissionId, solutionFile, solutionPath } from "./file";
import type { SolutionReply, SolutionState } from "./protocol";
import type { SolutionsStore, StoredSolution } from "./store";

/** A commit's lease: longer than its three GitHub calls can take (10 s each). */
export const CLAIM_MS = 60_000;
/** Pending solutions one sync commits at most. */
export const SYNC_COMMITS = 3;
/** The sync starts another commit only with this much of its time left. */
export const COMMIT_TIME_MS = 30_000;

/** Why a pending solution waits: its Accepted is still on pretests. */
export const HELD_REASON = "Waiting for the system tests: an Accepted on pretests isn't final yet.";
export const SETUP_REASON =
  "Saving to GitHub isn't set up: set GITHUB_SOLUTIONS_TOKEN and GITHUB_SOLUTIONS_REPO, and the next sync saves it.";
const BUSY_REASON = "Saving to GitHub now, in another tab or the sync.";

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
  /** The solutions repo, or null while GITHUB_SOLUTIONS_TOKEN or GITHUB_SOLUTIONS_REPO is unset. */
  repo: SolutionsRepo | null;
  now?: () => number;
}

export interface SaveDeps {
  isOwner: () => Promise<boolean>;
  /** The database and the repo, or null when the server can't write (no secret key). */
  connect: (() => Omit<CommitDeps, "now">) | null;
  now?: () => number;
}

/**
 * Saves the code of an Accepted made from the workspace, for the owner only:
 * the page sends the code it pressed Submit with once the verdict watch has
 * saved the Accepted. The code is kept in cp_solutions, then committed to the
 * solutions repo at once when it can be; otherwise the sync commits it later.
 */
export async function saveSolution(input: unknown, deps: SaveDeps): Promise<SolutionReply> {
  if (!(await deps.isOwner())) return refused("You're signed out. Sign in again to save the solution.");
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) return refused("That isn't a solution the dashboard can save.");
  if (!deps.connect) return refused("Saving solutions isn't set up: the server has no SUPABASE_SECRET_KEY.");

  const { problemId, submissionId, language, code } = parsed.data;
  const { store, repo } = deps.connect();
  let cleared: boolean;
  try {
    const submission = await store.readSubmission(submissionId);
    if (submission === null) {
      return { ok: false, error: "The Accepted isn't saved yet: try again in a moment.", retryable: true };
    }
    if (submission.problemId !== problemId) return refused(`Submission ${submissionId} isn't to ${problemId}.`);
    if (submission.verdict !== "OK") return refused(`Submission ${submissionId} isn't an Accepted.`);
    if (!languageMatches(language, submission.language)) {
      return refused(
        `Codeforces judged it as ${submission.language}, but the workspace sent ${LANGUAGES[language].label}, so its code wasn't saved.`,
      );
    }
    await store.addPending({ submissionId, problemId, language, code });
    const [attempts, dismissedAt] = await Promise.all([store.readAttempts(problemId), store.readDismissal(problemId)]);
    cleared = wasInUpsolveQueue(attempts, dismissedAt, submission.submittedAt);
  } catch (error: unknown) {
    const message = describe(error);
    console.error(`[solutions] couldn't keep submission ${submissionId}:`, message);
    return { ok: false, error: message, retryable: true };
  }

  const solution = await commitSolution(submissionId, { store, repo, now: deps.now });
  return { ok: true, solution, clearedFromUpsolve: cleared };
}

/**
 * Commits one pending solution, when its lease can be taken: the page's save
 * and the sync both come through here. A file that already holds this
 * submission's code is recorded, not committed again; one holding a later
 * Accepted is left alone. Anything that fails keeps the solution pending.
 */
export async function commitSolution(submissionId: number, deps: CommitDeps): Promise<SolutionState> {
  const now = deps.now ?? Date.now;
  const { store, repo } = deps;
  const at = now();

  let solution: StoredSolution | null;
  try {
    solution = await store.claim(submissionId, iso(at), iso(at + CLAIM_MS));
    if (solution === null) {
      const current = await store.readSolution(submissionId);
      return current ? stateOf(current, BUSY_REASON) : { status: "pending", reason: BUSY_REASON, held: false };
    }
  } catch (error: unknown) {
    const message = describe(error);
    console.error(`[solutions] couldn't take submission ${submissionId}:`, message);
    return { status: "pending", reason: message, held: false };
  }

  try {
    return await commitClaimed(solution, store, repo, now);
  } catch (error: unknown) {
    const message = describe(error);
    console.error(`[solutions] couldn't save submission ${submissionId} to GitHub:`, message);
    await store.release(submissionId, message, solution.attempts + 1).catch((releaseError: unknown) => {
      // Harmless: the lease runs out on its own after CLAIM_MS.
      console.error(`[solutions] couldn't give submission ${submissionId} back:`, describe(releaseError));
    });
    return { status: "pending", reason: message, held: false };
  }
}

async function commitClaimed(
  solution: StoredSolution,
  store: SolutionsStore,
  repo: SolutionsRepo | null,
  now: () => number,
): Promise<SolutionState> {
  const { submissionId, problemId, language } = solution;
  const submission = await store.readSubmission(submissionId);
  if (submission === null) throw new Error(`Submission ${submissionId} isn't in cp_submissions.`);
  if (submission.verdict !== "OK") {
    return skip(store, submissionId, `The full tests failed it (${submission.verdict}), so it isn't an Accepted any more.`);
  }
  if (submission.judgedOnPretests) {
    await store.release(submissionId, HELD_REASON, solution.attempts);
    return { status: "pending", reason: HELD_REASON, held: true };
  }
  if (repo === null) {
    await store.release(submissionId, SETUP_REASON, solution.attempts);
    return { status: "pending", reason: SETUP_REASON, held: false };
  }

  const path = solutionPath(problemId, language);
  const existing = await repo.readFile(path);
  const recorded = existing ? recordedSubmissionId(existing.text) : null;
  if (recorded !== null && recorded > submissionId) {
    return skip(store, submissionId, `A later Accepted is already saved at ${path}.`);
  }
  if (recorded === submissionId) {
    // Committed before, but the record was lost: record that commit.
    const commit = await repo.lastCommit(path);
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
 * The sync's retry: commits the oldest pending solutions, a few a run, while
 * time allows. Returns how many it committed; failures are logged and left
 * pending, so the sync's own result never depends on GitHub.
 */
export async function commitPendingSolutions(deps: PendingDeps): Promise<number> {
  const now = deps.now ?? Date.now;
  let pending: number[];
  try {
    pending = await deps.store.listPending(SYNC_COMMITS);
  } catch (error: unknown) {
    console.error("[solutions] couldn't list the pending solutions:", describe(error));
    return 0;
  }

  let committed = 0;
  for (const submissionId of pending) {
    if (now() + COMMIT_TIME_MS > deps.deadline) break;
    const state = await commitSolution(submissionId, deps);
    if (state.status === "committed") committed += 1;
  }
  return committed;
}

/** A row's state as the page shows it; `busyReason` for a pending row someone else holds. */
function stateOf(solution: StoredSolution, busyReason: string): SolutionState {
  if (solution.status === "committed" && solution.commitUrl && solution.githubPath) {
    return { status: "committed", url: solution.commitUrl, path: solution.githubPath };
  }
  if (solution.status === "skipped") return { status: "skipped", reason: solution.lastError ?? "It won't be saved." };
  const held = solution.lastError === HELD_REASON;
  return { status: "pending", reason: held ? HELD_REASON : busyReason, held };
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
