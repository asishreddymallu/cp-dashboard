import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { CF_PLATFORM } from "@/lib/codeforces/rows";
import { READ_PAGE } from "@/lib/codeforces/store";
import { supabaseReason } from "@/lib/supabase/reason";
import { activityStart, buildActivity, type Activity } from "./activity";
import { buildRatingHistory, type RatingHistory } from "./rating-history";
import { buildSolvedByRating, type SolvedByRating } from "./solved-by-rating";
import { buildTagGrid, type TagGrid } from "./tag-grid";

/*
 * The /analytics cards' data, read with the signed-in session so RLS applies:
 * only the owner gets rows. Each card loads on its own, so one failing read
 * leaves the others standing.
 */

export type AnalyticsLoad<T> = { ok: true; data: T } | { ok: false; error: string };

const RATING_HISTORY = "the rating history";
const TAG_GRID = "the tag and rating stats";
const SOLVED_BY_RATING = "the solves by rating";
const ACTIVITY = "the daily activity";

const count = z.number().int().nonnegative();

const ratingChangeRowsSchema = z.array(
  z.object({
    contest_id: z.string(),
    contest_name: z.string(),
    rank: z.number().int(),
    old_rating: z.number().int(),
    new_rating: z.number().int(),
    rated_at: z.iso.datetime({ offset: true }),
  }),
);
const tagRowsSchema = z.array(
  z.object({
    tag: z.string(),
    rating: z.number().int().multipleOf(100),
    attempted: count,
    solved: count,
    wrong_before_solve: count,
  }),
);
const unratedRowsSchema = z.array(z.object({ attempted: count }));
const untaggedRowsSchema = z.array(z.object({ problem_id: z.string() }));
/** The tag the stats leave out: it marks joke and unusual-format problems, not a topic. */
const SPECIAL_TAG = "*special";
const solvedRowsSchema = z.array(
  z.object({ rating: z.number().int().nullable(), attempted: count, solved: count }),
);
const dayRowsSchema = z.array(
  z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), accepted: count }),
);

/** What a PostgREST read resolves to, as far as these loaders need. */
interface Reply {
  data: unknown;
  error: { message: string } | null;
  status: number;
}

export async function loadRatingHistory(
  supabase: SupabaseClient,
): Promise<AnalyticsLoad<RatingHistory | null>> {
  const reply = await readAll((from, to) =>
    supabase
      .from("cp_rating_changes")
      .select("contest_id, contest_name, rank, old_rating, new_rating, rated_at")
      .eq("platform", CF_PLATFORM)
      .order("rated_at")
      .order("contest_id")
      .range(from, to),
  );
  const rows = checked(RATING_HISTORY, ratingChangeRowsSchema, reply);
  return rows.ok ? { ok: true, data: buildRatingHistory(rows.data) } : rows;
}

export async function loadTagGrid(supabase: SupabaseClient): Promise<AnalyticsLoad<TagGrid>> {
  const [stats, unrated, untagged] = await Promise.all([
    readAll((from, to) =>
      supabase
        .from("cp_tag_rating_stats")
        .select("tag, rating, attempted, solved, wrong_before_solve")
        .eq("platform", CF_PLATFORM)
        .order("tag")
        .order("rating")
        .range(from, to),
    ),
    supabase
      .from("cp_solved_by_rating")
      .select("attempted")
      .eq("platform", CF_PLATFORM)
      .is("rating", null),
    // Rated problems whose tags, if any, are only *special: the stats have no row for them.
    readAll((from, to) =>
      supabase
        .from("cp_problem_attempts")
        .select("problem_id")
        .eq("platform", CF_PLATFORM)
        .not("rating", "is", null)
        .containedBy("tags", [SPECIAL_TAG])
        .order("problem_id")
        .range(from, to),
    ),
  ]);
  const statRows = checked(TAG_GRID, tagRowsSchema, stats);
  if (!statRows.ok) return statRows;
  const unratedRows = checked(TAG_GRID, unratedRowsSchema, unrated);
  if (!unratedRows.ok) return unratedRows;
  const untaggedRows = checked(TAG_GRID, untaggedRowsSchema, untagged);
  if (!untaggedRows.ok) return untaggedRows;
  return {
    ok: true,
    data: buildTagGrid(statRows.data, {
      unrated: unratedRows.data[0]?.attempted ?? 0,
      untagged: untaggedRows.data.length,
    }),
  };
}

export async function loadSolvedByRating(
  supabase: SupabaseClient,
): Promise<AnalyticsLoad<SolvedByRating>> {
  // A row per problem rating: a few dozen, well within one page.
  const reply = await supabase
    .from("cp_solved_by_rating")
    .select("rating, attempted, solved")
    .eq("platform", CF_PLATFORM);
  const rows = checked(SOLVED_BY_RATING, solvedRowsSchema, reply);
  return rows.ok ? { ok: true, data: buildSolvedByRating(rows.data) } : rows;
}

/** `now` (epoch ms) fixes the heatmap's last day: today in India. */
export async function loadActivity(
  supabase: SupabaseClient,
  now: number,
): Promise<AnalyticsLoad<Activity>> {
  // A row per day for at most 53 weeks: within one page.
  const reply = await supabase
    .from("cp_daily_accepted")
    .select("day, accepted")
    .eq("platform", CF_PLATFORM)
    .gte("day", activityStart(now))
    .order("day");
  const rows = checked(ACTIVITY, dayRowsSchema, reply);
  return rows.ok ? { ok: true, data: buildActivity(rows.data, now) } : rows;
}

/** Every row of a read, a page at a time: PostgREST answers with at most READ_PAGE rows. */
async function readAll(page: (from: number, to: number) => PromiseLike<Reply>): Promise<Reply> {
  let rows: unknown[] = [];
  for (let from = 0; ; from += READ_PAGE) {
    const reply = await page(from, from + READ_PAGE - 1);
    if (reply.error || !Array.isArray(reply.data)) return reply;
    rows = [...rows, ...reply.data];
    if (reply.data.length < READ_PAGE) return { ...reply, data: rows };
  }
}

/**
 * The reply's rows if Supabase sent them in the expected shape; otherwise why
 * not. A shape the schema turns down is logged with the fields it named, for
 * the server log only: the card says just that the shape was unexpected.
 */
function checked<T>(what: string, schema: z.ZodType<T>, reply: Reply): AnalyticsLoad<T> {
  if (reply.error) return failure(what, supabaseReason(reply.error, reply.status));
  const rows = schema.safeParse(reply.data);
  return rows.success
    ? { ok: true, data: rows.data }
    : failure(what, "Supabase returned them in an unexpected shape.", z.prettifyError(rows.error));
}

function failure(what: string, message: string, detail?: string): { ok: false; error: string } {
  const logged = detail === undefined ? [message] : [message, detail];
  console.error(`[analytics] reading ${what} failed:`, ...logged);
  return { ok: false, error: `Couldn't read ${what}: ${message}` };
}
