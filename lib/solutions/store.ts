import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { CF_PLATFORM } from "@/lib/codeforces/rows";
import { LANGUAGE_IDS, type LanguageId } from "@/lib/run/languages";
import { supabaseReason } from "@/lib/supabase/reason";
import type { Attempt } from "@/lib/upsolve/queue";

/** A problem's attempts read to tell whether an Accepted cleared it from the upsolve queue. */
const ATTEMPTS_READ = 500;

/** A cp_submissions row, as saving a solution needs it. */
export interface StoredSubmission {
  problemId: string;
  verdict: string;
  timeMs: number | null;
  memoryKb: number | null;
  /** The language as Codeforces names it. */
  language: string;
  submittedAt: string;
  judgedOnPretests: boolean;
}

export interface StoredProblem {
  name: string;
  rating: number | null;
  tags: string[];
}

export type SolutionStatus = "pending" | "committed" | "skipped";

/** A cp_solutions row. */
export interface StoredSolution {
  submissionId: number;
  problemId: string;
  language: LanguageId;
  code: string;
  status: SolutionStatus;
  githubPath: string | null;
  commitUrl: string | null;
  lastError: string | null;
  /** Tries so far, the waits for a verdict or the system tests included. */
  attempts: number;
  /** ISO time the code was kept. */
  createdAt: string;
}

export interface NewSolution {
  submissionId: number;
  problemId: string;
  language: LanguageId;
  code: string;
}

export interface CommitRecord {
  path: string;
  sha: string;
  url: string;
  /** ISO time. */
  at: string;
}

/** What saving solutions reads and writes, through the secret key (past RLS). */
export interface SolutionsStore {
  readSubmission(submissionId: number): Promise<StoredSubmission | null>;
  readProblem(problemId: string): Promise<StoredProblem | null>;
  /** The problem's judged and unjudged submissions, newest first. */
  readAttempts(problemId: string): Promise<Attempt[]>;
  /** When the problem was last dismissed from the upsolve queue, or null. */
  readDismissal(problemId: string): Promise<string | null>;
  /** Keeps the code as a pending solution; a row already there is left as it is. */
  addPending(solution: NewSolution): Promise<void>;
  readSolution(submissionId: number): Promise<StoredSolution | null>;
  /**
   * Takes the row's lease until `until`, when it's pending and its lease is
   * free or over at `now`; returns the row, or null when it can't be taken.
   */
  claim(submissionId: number, now: string, until: string): Promise<StoredSolution | null>;
  /** Gives the lease back, still pending, with why it isn't committed yet and the tries so far. */
  release(submissionId: number, reason: string, attempts: number): Promise<void>;
  markCommitted(submissionId: number, commit: CommitRecord): Promise<void>;
  markSkipped(submissionId: number, reason: string): Promise<void>;
  /** Pending solutions, the least-tried first, then the oldest: waiting rows can't crowd out the rest. */
  listPending(limit: number): Promise<number[]>;
}

const SOLUTION_COLUMNS =
  "submission_id, problem_id, language, code, status, github_path, commit_url, last_error, attempts, created_at";

const solutionRowSchema = z.object({
  submission_id: z.number().int(),
  problem_id: z.string(),
  language: z.enum(LANGUAGE_IDS),
  code: z.string(),
  status: z.enum(["pending", "committed", "skipped"]),
  github_path: z.string().nullable(),
  commit_url: z.string().nullable(),
  last_error: z.string().nullable(),
  attempts: z.number().int(),
  created_at: z.string(),
});
const solutionRowsSchema = z.array(solutionRowSchema);
const submissionRowsSchema = z.array(
  z.object({
    problem_id: z.string(),
    verdict: z.string(),
    time_ms: z.number().int().nullable(),
    memory_kb: z.number().int().nullable(),
    language: z.string(),
    submitted_at: z.string(),
    judged_on_pretests: z.boolean(),
  }),
);
const problemRowsSchema = z.array(
  z.object({ name: z.string(), rating: z.number().int().nullable(), tags: z.array(z.string()) }),
);
const attemptRowsSchema = z.array(
  z.object({ verdict: z.string(), submitted_at: z.string(), in_contest: z.boolean(), contest_id: z.string().nullable() }),
);
const phaseRowsSchema = z.array(z.object({ contest_id: z.string(), phase: z.string() }));
const dismissalRowsSchema = z.array(z.object({ dismissed_at: z.string() }));
const idRowsSchema = z.array(z.object({ submission_id: z.number().int() }));

export function createSupabaseSolutionsStore(supabase: SupabaseClient): SolutionsStore {
  const solutions = () => supabase.from("cp_solutions");

  /** Of these rounds, the ones Codeforces hasn't finished, as cp_upsolve_queue holds their attempts. */
  async function unfinishedRounds(contestIds: readonly string[]): Promise<Set<string>> {
    if (contestIds.length === 0) return new Set();
    const { data, error, status } = await supabase
      .from("cp_contests")
      .select("contest_id, phase")
      .eq("platform", CF_PLATFORM)
      .in("contest_id", [...new Set(contestIds)]);
    if (error) throw storeError("read the problem's rounds", error, status);
    return new Set(
      parseRows(phaseRowsSchema, data, "the rounds")
        .filter((row) => row.phase !== "FINISHED")
        .map((row) => row.contest_id),
    );
  }

  return {
    async readSubmission(submissionId) {
      const { data, error, status } = await supabase
        .from("cp_submissions")
        .select("problem_id, verdict, time_ms, memory_kb, language, submitted_at, judged_on_pretests")
        .eq("platform", CF_PLATFORM)
        .eq("submission_id", submissionId);
      if (error) throw storeError("read the submission", error, status);
      const [row] = parseRows(submissionRowsSchema, data, "the submission");
      if (!row) return null;
      return {
        problemId: row.problem_id,
        verdict: row.verdict,
        timeMs: row.time_ms,
        memoryKb: row.memory_kb,
        language: row.language,
        submittedAt: row.submitted_at,
        judgedOnPretests: row.judged_on_pretests,
      };
    },

    async readProblem(problemId) {
      const { data, error, status } = await supabase
        .from("cp_problems")
        .select("name, rating, tags")
        .eq("platform", CF_PLATFORM)
        .eq("problem_id", problemId);
      if (error) throw storeError("read the problem", error, status);
      return parseRows(problemRowsSchema, data, "the problem")[0] ?? null;
    },

    async readAttempts(problemId) {
      const { data, error, status } = await supabase
        .from("cp_submissions")
        .select("verdict, submitted_at, in_contest, contest_id")
        .eq("platform", CF_PLATFORM)
        .eq("problem_id", problemId)
        .order("submitted_at", { ascending: false })
        .limit(ATTEMPTS_READ);
      if (error) throw storeError("read the problem's attempts", error, status);
      const rows = parseRows(attemptRowsSchema, data, "the attempts");
      const unfinished = await unfinishedRounds(rows.flatMap((row) => (row.in_contest && row.contest_id ? [row.contest_id] : [])));
      return rows.map((row) => ({
        verdict: row.verdict,
        submittedAt: row.submitted_at,
        held: row.in_contest && row.contest_id !== null && unfinished.has(row.contest_id),
      }));
    },

    async readDismissal(problemId) {
      const { data, error, status } = await supabase
        .from("cp_upsolve_dismissals")
        .select("dismissed_at")
        .eq("platform", CF_PLATFORM)
        .eq("problem_id", problemId);
      if (error) throw storeError("read the upsolve dismissal", error, status);
      return parseRows(dismissalRowsSchema, data, "the dismissal")[0]?.dismissed_at ?? null;
    },

    async addPending(solution) {
      const { error, status } = await solutions().upsert(
        {
          platform: CF_PLATFORM,
          submission_id: solution.submissionId,
          problem_id: solution.problemId,
          language: solution.language,
          code: solution.code,
        },
        { onConflict: "platform,submission_id", ignoreDuplicates: true },
      );
      if (error) throw storeError("keep the solution", error, status);
    },

    async readSolution(submissionId) {
      const { data, error, status } = await solutions()
        .select(SOLUTION_COLUMNS)
        .eq("platform", CF_PLATFORM)
        .eq("submission_id", submissionId);
      if (error) throw storeError("read the solution", error, status);
      const [row] = parseRows(solutionRowsSchema, data, "the solution");
      return row ? toSolution(row) : null;
    },

    async claim(submissionId, now, until) {
      const { data, error, status } = await solutions()
        .update({ claimed_until: until })
        .eq("platform", CF_PLATFORM)
        .eq("submission_id", submissionId)
        .eq("status", "pending")
        // Quoted: a timestamp's ":" and "." are reserved inside or=(…).
        .or(`claimed_until.is.null,claimed_until.lt."${now}"`)
        .select(SOLUTION_COLUMNS);
      if (error) throw storeError("take the solution's lease", error, status);
      const [row] = parseRows(solutionRowsSchema, data, "the solution");
      return row ? toSolution(row) : null;
    },

    async release(submissionId, reason, attempts) {
      await update(submissionId, { claimed_until: null, last_error: reason, attempts }, "give the solution back");
    },

    async markCommitted(submissionId, commit) {
      await update(
        submissionId,
        {
          status: "committed",
          github_path: commit.path,
          commit_sha: commit.sha,
          commit_url: commit.url,
          committed_at: commit.at,
          claimed_until: null,
          last_error: null,
        },
        "record the commit",
      );
    },

    async markSkipped(submissionId, reason) {
      await update(submissionId, { status: "skipped", claimed_until: null, last_error: reason }, "record the skip");
    },

    async listPending(limit) {
      const { data, error, status } = await solutions()
        .select("submission_id")
        .eq("platform", CF_PLATFORM)
        .eq("status", "pending")
        .order("attempts", { ascending: true })
        .order("created_at", { ascending: true })
        .limit(limit);
      if (error) throw storeError("list the pending solutions", error, status);
      return parseRows(idRowsSchema, data, "the pending solutions").map((row) => row.submission_id);
    },
  };

  async function update(submissionId: number, values: Record<string, unknown>, action: string): Promise<void> {
    const { error, status } = await solutions()
      .update(values)
      .eq("platform", CF_PLATFORM)
      .eq("submission_id", submissionId);
    if (error) throw storeError(action, error, status);
  }
}

function toSolution(row: z.infer<typeof solutionRowSchema>): StoredSolution {
  return {
    submissionId: row.submission_id,
    problemId: row.problem_id,
    language: row.language,
    code: row.code,
    status: row.status,
    githubPath: row.github_path,
    commitUrl: row.commit_url,
    lastError: row.last_error,
    attempts: row.attempts,
    createdAt: row.created_at,
  };
}

function storeError(action: string, error: { message: string }, status: number): Error {
  return new Error(`Supabase couldn't ${action}: ${supabaseReason(error, status)}`);
}

function parseRows<T>(schema: z.ZodType<T>, data: unknown, what: string): T {
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new Error(`Supabase returned ${what} in an unexpected shape.`);
  return parsed.data;
}
