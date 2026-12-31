import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { CF_PLATFORM } from "@/lib/codeforces/rows";
import { supabaseReason } from "@/lib/supabase/reason";
import { PAGE_SIZE, toArgs, type BrowseFilters } from "./filters";

/** A problem as the browser lists it. */
export interface ProblemRow {
  problemId: string;
  name: string;
  /** Null until Codeforces rates it. */
  rating: number | null;
  tags: string[];
  /** How many people solved it, all of Codeforces; null when unknown. */
  solvedCount: number | null;
  /** Your status: solved, tried and not solved, or never tried. */
  status: "solved" | "tried" | "untried";
  /** Wrong attempts before you solved it; null unless you did. */
  wrongBeforeSolve: number | null;
  roundType: string;
}

export interface BrowsePage {
  rows: ProblemRow[];
  /** How many problems match the filters, over every page. */
  total: number;
  page: number;
  pages: number;
}

export type BrowseLoad = { ok: true; data: BrowsePage } | { ok: false; error: string };

const rowsSchema = z.array(
  z.object({
    problem_id: z.string(),
    name: z.string(),
    rating: z.number().int().nullable(),
    tags: z.array(z.string()),
    solved_count: z.number().int().nullable(),
    status: z.enum(["solved", "tried", "untried"]),
    wrong_before_solve: z.number().int().nullable(),
    round_type: z.string(),
    total: z.coerce.number().int().nonnegative(),
  }),
);
const tagRowsSchema = z.array(z.object({ tag: z.string(), problems: z.number().int().nonnegative() }));

export interface TagOption {
  tag: string;
  problems: number;
}

const failure = (what: string, reason: string): { ok: false; error: string } => {
  console.error(`[problems] reading ${what} failed:`, reason);
  return { ok: false, error: `Couldn't read ${what}: ${reason}` };
};

type Page = { rows: ProblemRow[]; total: number } | { error: string };

async function readPage(supabase: SupabaseClient, filters: BrowseFilters, page: number): Promise<Page> {
  const { data, error, status } = await supabase.rpc("cp_browse_problems", toArgs(filters, page));
  if (error) return { error: supabaseReason(error, status) };
  const parsed = rowsSchema.safeParse(data);
  if (!parsed.success) return { error: "Supabase returned them in an unexpected shape." };
  return {
    total: parsed.data[0]?.total ?? 0,
    rows: parsed.data.map((row) => ({
      problemId: row.problem_id,
      name: row.name,
      rating: row.rating,
      tags: row.tags,
      solvedCount: row.solved_count,
      status: row.status,
      wrongBeforeSolve: row.wrong_before_solve,
      roundType: row.round_type,
    })),
  };
}

/**
 * One page of the problems matching the filters, read with the signed-in
 * session so RLS applies. A page past the last one gives the last page, which
 * takes a second read: an empty page has no total to say where the last is.
 */
export async function loadBrowse(supabase: SupabaseClient, filters: BrowseFilters): Promise<BrowseLoad> {
  let page = filters.page;
  let read = await readPage(supabase, filters, page);
  if ("error" in read) return failure("the problems", read.error);
  if (read.rows.length === 0 && page > 1) {
    const firstPage = await readPage(supabase, filters, 1);
    if ("error" in firstPage) return failure("the problems", firstPage.error);
    page = Math.max(1, Math.ceil(firstPage.total / PAGE_SIZE));
    read = page === 1 ? firstPage : await readPage(supabase, filters, page);
    if ("error" in read) return failure("the problems", read.error);
  }
  return { ok: true, data: { rows: read.rows, total: read.total, page, pages: Math.max(1, Math.ceil(read.total / PAGE_SIZE)) } };
}

/** The tags the browser offers, with how many problems carry each, A to Z. */
export async function loadTagOptions(
  supabase: SupabaseClient,
): Promise<{ ok: true; tags: TagOption[] } | { ok: false; error: string }> {
  const { data, error, status } = await supabase
    .from("cp_problem_tag_counts")
    .select("tag, problems")
    .eq("platform", CF_PLATFORM)
    .order("tag");
  if (error) return failure("the tags", supabaseReason(error, status));
  const parsed = tagRowsSchema.safeParse(data);
  if (!parsed.success) return failure("the tags", "Supabase returned them in an unexpected shape.");
  return { ok: true, tags: parsed.data };
}
