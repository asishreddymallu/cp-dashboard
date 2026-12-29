import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { CF_PLATFORM } from "@/lib/codeforces/rows";
import { isLanguageId, type LanguageId } from "@/lib/run/languages";
import { SECTION_KINDS, type Sample, type StatementSection } from "@/lib/statements/capture";
import { supabaseReason } from "@/lib/supabase/reason";
import type { ServerDraft } from "./autosave";

/** More of a problem's submissions than anyone makes. */
const SUBMISSIONS_LIMIT = 50;
/** Draft rows read for the Problems page; a problem has one per language. */
const RECENT_DRAFTS_LIMIT = 20;
const UNEXPECTED_SHAPE = "Supabase returned it in an unexpected shape.";

export interface WorkspaceProblem {
  problemId: string;
  name: string;
  rating: number | null;
  tags: string[];
  url: string;
}

export interface WorkspaceStatement {
  title: string;
  timeLimitMs: number | null;
  memoryLimitMb: number | null;
  sections: StatementSection[];
  samples: Sample[];
  sourceUrl: string;
}

/** One of your Codeforces submissions to the problem, as the sync stored it. */
export interface WorkspaceSubmission {
  id: number;
  /** Codeforces' code, such as OK or WRONG_ANSWER. */
  verdict: string;
  language: string;
  submittedAt: string;
  timeMs: number | null;
  memoryKb: number | null;
  passedTestCount: number | null;
  /** Its code in the solutions repo (milestone 6b); null when the workspace never sent any. */
  solution: { status: "pending" | "committed" | "skipped"; url: string | null } | null;
}

export interface WorkspaceData {
  /** Null until a sync brings the problem in. */
  problem: WorkspaceProblem | null;
  /** Null until the capture script sends the problem's page. */
  statement: WorkspaceStatement | null;
  drafts: Partial<Record<LanguageId, ServerDraft>>;
  templates: Partial<Record<LanguageId, string>>;
  /** Newest first. */
  submissions: WorkspaceSubmission[];
  /** Tried and not solved yet: the problem is in the upsolve queue on Today. */
  inUpsolveQueue: boolean;
}

export type WorkspaceLoad = { ok: true; data: WorkspaceData } | { ok: false; error: string };

/** A problem with a draft, for the Problems page: its newest draft. */
export interface RecentDraft {
  problemId: string;
  language: LanguageId;
  updatedAt: string;
  /** Null until a sync brings the problem in. */
  name: string | null;
  rating: number | null;
}

export type RecentDraftsLoad = { ok: true; data: RecentDraft[] } | { ok: false; error: string };

const problemRowsSchema = z.array(
  z.object({
    problem_id: z.string(),
    name: z.string(),
    rating: z.number().int().nullable(),
    tags: z.array(z.string()),
    url: z.string(),
  }),
);
const statementRowsSchema = z.array(
  z.object({
    title: z.string(),
    time_limit_ms: z.number().int().nullable(),
    memory_limit_mb: z.number().int().nullable(),
    sections: z.array(z.object({ kind: z.enum(SECTION_KINDS), title: z.string().nullish(), html: z.string() })),
    samples: z.array(z.object({ input: z.string(), output: z.string() })),
    source_url: z.string(),
  }),
);
const draftRowsSchema = z.array(z.object({ language: z.string(), code: z.string(), updated_at: z.string() }));
const templateRowsSchema = z.array(z.object({ language: z.string(), code: z.string() }));
const submissionRowsSchema = z.array(
  z.object({
    submission_id: z.number().int(),
    verdict: z.string(),
    language: z.string(),
    submitted_at: z.string(),
    time_ms: z.number().int().nullable(),
    memory_kb: z.number().int().nullable(),
    passed_test_count: z.number().int().nullable(),
  }),
);
const solutionRowsSchema = z.array(
  z.object({
    submission_id: z.number().int(),
    status: z.enum(["pending", "committed", "skipped"]),
    commit_url: z.string().nullable(),
  }),
);
const upsolveRowsSchema = z.array(z.object({ problem_id: z.string() }));
const recentDraftRowsSchema = z.array(
  z.object({ problem_id: z.string(), language: z.string(), updated_at: z.string() }),
);
const problemNameRowsSchema = z.array(
  z.object({ problem_id: z.string(), name: z.string(), rating: z.number().int().nullable() }),
);

/** What supabase-js resolves a read to. */
interface SupabaseReply {
  data: unknown;
  error: { message: string } | null;
  status: number;
}

type Rows<T> = { ok: true; rows: T } | { ok: false; error: string };

/**
 * Everything the workspace shows for one problem, read with the signed-in
 * session so RLS applies: only the owner gets rows. `problemId` must already
 * match PROBLEM_ID.
 */
export async function loadWorkspace(supabase: SupabaseClient, problemId: string): Promise<WorkspaceLoad> {
  const [problem, statement, drafts, templates, submissions, solutions, upsolve] = await Promise.all([
    supabase
      .from("cp_problems")
      .select("problem_id, name, rating, tags, url")
      .eq("platform", CF_PLATFORM)
      .eq("problem_id", problemId)
      .limit(1),
    supabase
      .from("cp_statements")
      .select("title, time_limit_ms, memory_limit_mb, sections, samples, source_url")
      .eq("platform", CF_PLATFORM)
      .eq("problem_id", problemId)
      .limit(1),
    supabase.from("cp_drafts").select("language, code, updated_at").eq("platform", CF_PLATFORM).eq("problem_id", problemId),
    supabase.from("cp_templates").select("language, code"),
    supabase
      .from("cp_submissions")
      .select("submission_id, verdict, language, submitted_at, time_ms, memory_kb, passed_test_count")
      .eq("platform", CF_PLATFORM)
      .eq("problem_id", problemId)
      .order("submitted_at", { ascending: false })
      .limit(SUBMISSIONS_LIMIT),
    supabase
      .from("cp_solutions")
      .select("submission_id, status, commit_url")
      .eq("platform", CF_PLATFORM)
      .eq("problem_id", problemId),
    supabase.from("cp_upsolve_queue").select("problem_id").eq("platform", CF_PLATFORM).eq("problem_id", problemId),
  ]);

  const problemRows = rowsFrom("the problem", problem, problemRowsSchema);
  if (!problemRows.ok) return problemRows;
  const statementRows = rowsFrom("its statement", statement, statementRowsSchema);
  if (!statementRows.ok) return statementRows;
  const draftRows = rowsFrom("your drafts", drafts, draftRowsSchema);
  if (!draftRows.ok) return draftRows;
  const templateRows = rowsFrom("your templates", templates, templateRowsSchema);
  if (!templateRows.ok) return templateRows;
  const submissionRows = rowsFrom("your submissions", submissions, submissionRowsSchema);
  if (!submissionRows.ok) return submissionRows;
  // Extras only (the Submissions tab's GitHub cell, the heading's upsolve note):
  // when they can't be read, the workspace opens without them. rowsFrom logs why.
  const solutionRows = rowsFrom("your saved solutions", solutions, solutionRowsSchema);
  const upsolveRows = rowsFrom("the upsolve queue", upsolve, upsolveRowsSchema);

  const solutionOf = new Map(
    (solutionRows.ok ? solutionRows.rows : []).map(
      (row) => [row.submission_id, { status: row.status, url: row.commit_url }] as const,
    ),
  );
  const [problemRow] = problemRows.rows;
  const [statementRow] = statementRows.rows;
  return {
    ok: true,
    data: {
      problem: problemRow
        ? {
            problemId: problemRow.problem_id,
            name: problemRow.name,
            rating: problemRow.rating,
            tags: problemRow.tags,
            url: problemRow.url,
          }
        : null,
      statement: statementRow
        ? {
            title: statementRow.title,
            timeLimitMs: statementRow.time_limit_ms,
            memoryLimitMb: statementRow.memory_limit_mb,
            sections: statementRow.sections.map(({ kind, title, html }) => (title ? { kind, title, html } : { kind, html })),
            samples: statementRow.samples,
            sourceUrl: statementRow.source_url,
          }
        : null,
      drafts: byLanguage(draftRows.rows, (row) => ({ code: row.code, updatedAt: row.updated_at })),
      templates: byLanguage(templateRows.rows, (row) => row.code),
      submissions: submissionRows.rows.map((row) => ({
        id: row.submission_id,
        verdict: row.verdict,
        language: row.language,
        submittedAt: row.submitted_at,
        timeMs: row.time_ms,
        memoryKb: row.memory_kb,
        passedTestCount: row.passed_test_count,
        solution: solutionOf.get(row.submission_id) ?? null,
      })),
      inUpsolveQueue: upsolveRows.ok && upsolveRows.rows.length > 0,
    },
  };
}

/** The problems you have drafts for, each with its newest draft, newest first. */
export async function loadRecentDrafts(
  supabase: SupabaseClient,
  limit: number = RECENT_DRAFTS_LIMIT,
): Promise<RecentDraftsLoad> {
  const drafts = await supabase
    .from("cp_drafts")
    .select("problem_id, language, updated_at")
    .eq("platform", CF_PLATFORM)
    .order("updated_at", { ascending: false })
    .limit(limit);
  const draftRows = rowsFrom("your drafts", drafts, recentDraftRowsSchema);
  if (!draftRows.ok) return draftRows;

  const newest = newestPerProblem(draftRows.rows);
  if (newest.length === 0) return { ok: true, data: [] };

  const problems = await supabase
    .from("cp_problems")
    .select("problem_id, name, rating")
    .eq("platform", CF_PLATFORM)
    .in("problem_id", newest.map((draft) => draft.problemId));
  const problemRows = rowsFrom("the drafts' problems", problems, problemNameRowsSchema);
  if (!problemRows.ok) return problemRows;

  const byId = new Map(problemRows.rows.map((row) => [row.problem_id, row]));
  return {
    ok: true,
    data: newest.map((draft) => ({
      ...draft,
      name: byId.get(draft.problemId)?.name ?? null,
      rating: byId.get(draft.problemId)?.rating ?? null,
    })),
  };
}

/**
 * Each problem's first draft row, which is its newest since the rows come
 * newest first, leaving out languages the editor doesn't have.
 */
function newestPerProblem(rows: z.infer<typeof recentDraftRowsSchema>): Omit<RecentDraft, "name" | "rating">[] {
  return rows.reduce<Omit<RecentDraft, "name" | "rating">[]>(
    (kept, { problem_id, language, updated_at }) =>
      !isLanguageId(language) || kept.some((draft) => draft.problemId === problem_id)
        ? kept
        : [...kept, { problemId: problem_id, language, updatedAt: updated_at }],
    [],
  );
}

/** A read's rows, checked against `schema`; or why there are none, logged. */
function rowsFrom<T>(what: string, reply: SupabaseReply, schema: z.ZodType<T>): Rows<T> {
  if (reply.error) return failure(what, supabaseReason(reply.error, reply.status));
  const parsed = schema.safeParse(reply.data);
  return parsed.success ? { ok: true, rows: parsed.data } : failure(what, UNEXPECTED_SHAPE);
}

function failure(what: string, reason: string): { ok: false; error: string } {
  console.error(`[workspace] reading ${what} failed:`, reason);
  return { ok: false, error: `Couldn't read ${what}: ${reason}` };
}

/** Rows keyed by their language, leaving out languages the editor doesn't have. */
function byLanguage<Row extends { language: string }, T>(
  rows: readonly Row[],
  value: (row: Row) => T,
): Partial<Record<LanguageId, T>> {
  return Object.fromEntries(
    rows.flatMap((row) => (isLanguageId(row.language) ? [[row.language, value(row)] as const] : [])),
  );
}
