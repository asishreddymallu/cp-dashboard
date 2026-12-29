import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { CF_PLATFORM, CONTEST_KINDS, type ContestKind } from "@/lib/codeforces/rows";
import { DAY_MS } from "@/lib/date";
import { supabaseReason } from "@/lib/supabase/reason";

/** /contests lists this many of your rounds. */
export const RECENT_ROUNDS = 10;
/** Today's Last round card shows a round for this long after its end. */
export const LAST_ROUND_SHOWN_MS = 3 * DAY_MS;
/** OK submissions of ten rounds: a dozen problems each, with room to spare. */
const SOLVED_LIMIT = 500;

/** A round you took part in that has ended, as Today's Last round card and /contests show it. */
export interface PastRound {
  contestId: string;
  name: string;
  kind: ContestKind | null;
  /** Epoch ms. */
  startAt: number;
  endAt: number;
  /** Codeforces' phase: FINISHED once the system tests are done. */
  phase: string;
  /** Submitted to it as a contestant; false when you only registered. */
  submitted: boolean;
  /**
   * Your place in the official standings Codeforces serves now; null until they've been read. It's the
   * number the friends table shows. It can be better than `ratedRank`: people ahead of you when ratings
   * were worked out may have been removed from the standings since.
   */
  standingsRank: number | null;
  /** The rank your rating change was worked out at (your Codeforces profile's); null until it's published. */
  ratedRank: number | null;
  /** Problems you got Accepted in the round (on pretests until it finishes). */
  solved: number;
  /** Your rating before and after it; null until Codeforces publishes the change, or for an unrated round. */
  rating: { old: number; new: number } | null;
}

export type PastRoundsLoad = { ok: true; rounds: PastRound[] } | { ok: false; error: string };

const roundRowsSchema = z.array(
  z.object({
    contest_id: z.string(),
    name: z.string(),
    kind: z.enum(CONTEST_KINDS).nullable(),
    phase: z.string(),
    start_at: z.string(),
    end_at: z.string(),
    submitted: z.boolean(),
  }),
);
const lineRowsSchema = z.array(
  z.object({
    contest_id: z.string(),
    rows: z.array(z.object({ rank: z.number().int(), yours: z.boolean() })),
  }),
);
const ratingRowsSchema = z.array(
  z.object({ contest_id: z.string(), rank: z.number().int(), old_rating: z.number().int(), new_rating: z.number().int() }),
);
const solvedRowsSchema = z.array(z.object({ contest_id: z.string(), problem_id: z.string() }));

/**
 * Your rounds that have ended, newest first, with your rank, what you solved
 * and the rating change, read with the signed-in session so RLS applies.
 */
export async function loadPastRounds(
  supabase: SupabaseClient,
  now: number,
  limit: number = RECENT_ROUNDS,
): Promise<PastRoundsLoad> {
  const rounds = await supabase
    .from("cp_my_contests")
    .select("contest_id, name, kind, phase, start_at, end_at, submitted")
    .eq("platform", CF_PLATFORM)
    .lte("end_at", new Date(now).toISOString())
    .order("end_at", { ascending: false })
    .limit(limit);
  if (rounds.error) return failure(supabaseReason(rounds.error, rounds.status));
  const parsed = roundRowsSchema.safeParse(rounds.data);
  if (!parsed.success) return failure("Supabase returned them in an unexpected shape.");
  if (parsed.data.length === 0) return { ok: true, rounds: [] };

  const ids = parsed.data.map((row) => row.contest_id);
  const [lines, ratings, solved] = await Promise.all([
    supabase.from("cp_contest_standings").select("contest_id, rows").eq("platform", CF_PLATFORM).in("contest_id", ids),
    supabase
      .from("cp_rating_changes")
      .select("contest_id, rank, old_rating, new_rating")
      .eq("platform", CF_PLATFORM)
      .in("contest_id", ids),
    supabase
      .from("cp_submissions")
      .select("contest_id, problem_id")
      .eq("platform", CF_PLATFORM)
      .eq("in_contest", true)
      .eq("verdict", "OK")
      .in("contest_id", ids)
      .limit(SOLVED_LIMIT),
  ]);
  for (const reply of [lines, ratings, solved]) {
    if (reply.error) return failure(supabaseReason(reply.error, reply.status));
  }
  const lineRows = lineRowsSchema.safeParse(lines.data);
  const ratingRows = ratingRowsSchema.safeParse(ratings.data);
  const solvedRows = solvedRowsSchema.safeParse(solved.data);
  if (!lineRows.success || !ratingRows.success || !solvedRows.success) {
    return failure("Supabase returned them in an unexpected shape.");
  }

  const yourRank = new Map(
    lineRows.data.flatMap((row) => {
      const yours = row.rows.find((line) => line.yours);
      return yours ? [[row.contest_id, yours.rank] as const] : [];
    }),
  );
  const ratingOf = new Map(ratingRows.data.map((row) => [row.contest_id, row] as const));
  const solvedIn = new Map<string, Set<string>>();
  for (const row of solvedRows.data) {
    solvedIn.set(row.contest_id, (solvedIn.get(row.contest_id) ?? new Set()).add(row.problem_id));
  }

  return {
    ok: true,
    rounds: parsed.data.map((row) => {
      const rating = ratingOf.get(row.contest_id);
      return {
        contestId: row.contest_id,
        name: row.name,
        kind: row.kind,
        startAt: Date.parse(row.start_at),
        endAt: Date.parse(row.end_at),
        phase: row.phase,
        submitted: row.submitted,
        standingsRank: yourRank.get(row.contest_id) ?? null,
        ratedRank: rating?.rank ?? null,
        solved: solvedIn.get(row.contest_id)?.size ?? 0,
        rating: rating ? { old: rating.old_rating, new: rating.new_rating } : null,
      };
    }),
  };
}

/** The round Today's Last round card shows: your newest, while it ended under 3 days ago. */
export function pickLastRound(rounds: readonly PastRound[], now: number): PastRound | null {
  const [newest] = rounds;
  return newest && now - newest.endAt < LAST_ROUND_SHOWN_MS ? newest : null;
}

function failure(reason: string): PastRoundsLoad {
  console.error("[contests] reading your past rounds failed:", reason);
  return { ok: false, error: `Couldn't read your past rounds: ${reason}` };
}
