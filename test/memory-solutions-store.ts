import type { Commit, RepoFile, SolutionsRepo } from "@/lib/github/solutions-repo";
import type {
  CommitRecord,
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

/** An in-memory SolutionsStore that keeps cp_solutions' rules: one row per submission, and its lease. */
export class MemorySolutionsStore implements SolutionsStore {
  readonly submissions = new Map<number, StoredSubmission>();
  readonly problems = new Map<string, StoredProblem>();
  readonly attempts = new Map<string, Attempt[]>();
  readonly dismissals = new Map<string, string>();
  readonly rows = new Map<number, Row>();
  /** Calls that should fail, by method name. */
  readonly failing = new Set<keyof SolutionsStore>();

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

  async addPending(solution: { submissionId: number; problemId: string; language: "cpp" | "python"; code: string }) {
    this.check("addPending");
    if (this.rows.has(solution.submissionId)) return;
    this.rows.set(solution.submissionId, {
      ...solution,
      status: "pending",
      githubPath: null,
      commitUrl: null,
      lastError: null,
      attempts: 0,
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

  async listPending(limit: number) {
    this.check("listPending");
    return [...this.rows.values()]
      .filter((row) => row.status === "pending")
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
  };
}

/** An in-memory solutions repo: files by path, each write a new commit. */
export class MemorySolutionsRepo implements SolutionsRepo {
  readonly files = new Map<string, RepoFile & { commit: Commit }>();
  readonly writes: { path: string; text: string; message: string; replacing: string | null }[] = [];
  /** Thrown by the next call, then cleared. */
  failNext: Error | null = null;
  private commits = 0;

  private takeFailure(): void {
    const failure = this.failNext;
    this.failNext = null;
    if (failure) throw failure;
  }

  async readFile(path: string) {
    this.takeFailure();
    const file = this.files.get(path);
    return file ? { sha: file.sha, text: file.text } : null;
  }

  async writeFile(path: string, text: string, message: string, replacing: string | null) {
    this.takeFailure();
    const current = this.files.get(path);
    if ((current?.sha ?? null) !== replacing) throw new Error("sha mismatch");
    this.writes.push({ path, text, message, replacing });
    this.commits += 1;
    const sha = String(this.commits).padStart(40, "c");
    const commit = { sha, url: `https://github.com/someone/cp-solutions/commit/${sha}` };
    this.files.set(path, { sha: String(this.commits).padStart(40, "b"), text, commit });
    return commit;
  }

  async lastCommit(path: string) {
    this.takeFailure();
    return this.files.get(path)?.commit ?? null;
  }
}
