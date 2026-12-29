import type { Commit, RepoFile, SolutionsRepo } from "@/lib/github/solutions-repo";
import type {
  CommitRecord,
  NewSolution,
  SolutionsStore,
  StoredProblem,
  StoredSolution,
  StoredSubmission,
} from "@/lib/solutions/store";
import type { Attempt } from "@/lib/upsolve/queue";

interface Row extends StoredSolution {
  claimedUntil: string | null;
  commit: CommitRecord | null;
}

/**
 * An in-memory SolutionsStore that keeps cp_solutions' rules: one row per
 * submission, its lease, and the order listPending reads them in.
 */
export class MemorySolutionsStore implements SolutionsStore {
  readonly submissions = new Map<number, StoredSubmission>();
  readonly problems = new Map<string, StoredProblem>();
  readonly attempts = new Map<string, Attempt[]>();
  readonly dismissals = new Map<string, string>();
  readonly rows = new Map<number, Row>();
  /** Calls that should fail, by method name. */
  readonly failing = new Set<keyof SolutionsStore>();

  /** `now` stamps each kept solution's createdAt (epoch ms). */
  constructor(private readonly now: () => number = Date.now) {}

  private check(method: keyof SolutionsStore): void {
    if (this.failing.has(method)) throw new Error(`Supabase couldn't ${method}: connection reset`);
  }

  async readSubmission(id: number) {
    this.check("readSubmission");
    return this.submissions.get(id) ?? null;
  }

  async readProblem(problemId: string) {
    this.check("readProblem");
    return this.problems.get(problemId) ?? null;
  }

  async readAttempts(problemId: string) {
    this.check("readAttempts");
    return this.attempts.get(problemId) ?? [];
  }

  async readDismissal(problemId: string) {
    this.check("readDismissal");
    return this.dismissals.get(problemId) ?? null;
  }

  async addPending(solution: NewSolution) {
    this.check("addPending");
    if (this.rows.has(solution.submissionId)) return;
    this.rows.set(solution.submissionId, {
      ...solution,
      status: "pending",
      githubPath: null,
      commitUrl: null,
      lastError: null,
      attempts: 0,
      createdAt: new Date(this.now()).toISOString(),
      claimedUntil: null,
      commit: null,
    });
  }

  async readSolution(id: number) {
    this.check("readSolution");
    const row = this.rows.get(id);
    return row ? solutionOf(row) : null;
  }

  async claim(id: number, now: string, until: string) {
    this.check("claim");
    const row = this.rows.get(id);
    if (!row || row.status !== "pending") return null;
    if (row.claimedUntil !== null && row.claimedUntil >= now) return null;
    this.rows.set(id, { ...row, claimedUntil: until });
    return solutionOf(row);
  }

  async release(id: number, reason: string, attempts: number) {
    this.check("release");
    this.update(id, { claimedUntil: null, lastError: reason, attempts });
  }

  async markCommitted(id: number, commit: CommitRecord) {
    this.check("markCommitted");
    this.update(id, {
      status: "committed",
      githubPath: commit.path,
      commitUrl: commit.url,
      commit,
      claimedUntil: null,
      lastError: null,
    });
  }

  async markSkipped(id: number, reason: string) {
    this.check("markSkipped");
    this.update(id, { status: "skipped", claimedUntil: null, lastError: reason });
  }

  /** As the real store: the least-tried first, then the oldest. */
  async listPending(limit: number) {
    this.check("listPending");
    return [...this.rows.values()]
      .filter((row) => row.status === "pending")
      .sort((a, b) => a.attempts - b.attempts || a.createdAt.localeCompare(b.createdAt))
      .map((row) => row.submissionId)
      .slice(0, limit);
  }

  row(id: number): Row | undefined {
    return this.rows.get(id);
  }

  private update(id: number, values: Partial<Row>): void {
    const row = this.rows.get(id);
    if (row) this.rows.set(id, { ...row, ...values });
  }
}

function solutionOf(row: Row): StoredSolution {
  return {
    submissionId: row.submissionId,
    problemId: row.problemId,
    language: row.language,
    code: row.code,
    status: row.status,
    githubPath: row.githubPath,
    commitUrl: row.commitUrl,
    lastError: row.lastError,
    attempts: row.attempts,
    createdAt: row.createdAt,
  };
}

interface StoredCommit extends Commit {
  message: string;
}

/** An in-memory solutions repo: files by path, each write a new commit, as GitHub keeps them. */
export class MemorySolutionsRepo implements SolutionsRepo {
  readonly files = new Map<string, RepoFile>();
  /** Each path's commits, newest first. */
  readonly history = new Map<string, StoredCommit[]>();
  readonly writes: { path: string; text: string; message: string; replacing: string | null }[] = [];
  /** Thrown by the next call, then cleared. */
  failNext: Error | null = null;
  private = true;
  private commits = 0;

  private takeFailure(): void {
    const failure = this.failNext;
    this.failNext = null;
    if (failure) throw failure;
  }

  async readFile(path: string) {
    this.takeFailure();
    return this.files.get(path) ?? null;
  }

  async writeFile(path: string, text: string, message: string, replacing: string | null) {
    this.takeFailure();
    const current = this.files.get(path);
    // GitHub refuses a write that doesn't name the blob it replaces (HTTP 409 or 422).
    if ((current?.sha ?? null) !== replacing) throw new Error("sha mismatch");
    this.writes.push({ path, text, message, replacing });
    this.commits += 1;
    const sha = String(this.commits).padStart(40, "c");
    const commit = { sha, url: `https://github.com/someone/cp-solutions/commit/${sha}` };
    this.files.set(path, { sha: String(this.commits).padStart(40, "b"), text });
    this.history.set(path, [{ ...commit, message }, ...(this.history.get(path) ?? [])]);
    return commit;
  }

  async findCommit(path: string, submissionId: number) {
    this.takeFailure();
    const found = (this.history.get(path) ?? []).find((commit) => commit.message.endsWith(`submission ${submissionId}`));
    return found ? { sha: found.sha, url: found.url } : null;
  }

  async isPrivate() {
    this.takeFailure();
    return this.private;
  }
}
