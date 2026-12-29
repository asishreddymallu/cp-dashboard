import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { PROBLEM_ID } from "@/lib/codeforces/problem-id";
import { CF_PLATFORM } from "@/lib/codeforces/rows";
import { supabaseReason } from "@/lib/supabase/reason";

/** More problems than the queue's 60-day window will hold. */
const QUEUE_LIMIT = 200;

/** A problem on the upsolve queue (the cp_upsolve_queue view). */
export interface UpsolveItem {
  problemId: string;
  name: string;
  rating: number | null;
  /** Judged submissions to it, none of them Accepted; 0 for one opened in a round and never submitted. */
  wrongAttempts: number;
  /** Codeforces' code for the last of them, such as WRONG_ANSWER; null when there were none. */
  lastVerdict: string | null;
  /** ISO time of the last attempt, or of the round's end for a problem only opened in it. */
  lastAttemptAt: string;
  /** Tried or opened in one of your rounds, or in practice. */
  source: "contest" | "practice";
  /** The round's name, for a problem from one of your rounds. */
  contestName: string | null;
}

export type UpsolveLoad = { ok: true; items: UpsolveItem[] } | { ok: false; error: string };

const rowsSchema = z.array(
  z.object({
    problem_id: z.string(),
    name: z.string(),
    rating: z.number().int().nullable(),
    wrong_attempts: z.number().int(),
    last_verdict: z.string().nullable(),
    last_attempt_at: z.string(),
    source: z.enum(["contest", "practice"]),
    contest_name: z.string().nullable(),
  }),
);

/**
 * The upsolve queue, newest attempt first, read with the signed-in session so
 * RLS applies: only the owner gets rows.
 */
export async function loadUpsolveQueue(supabase: SupabaseClient): Promise<UpsolveLoad> {
  const { data, error, status } = await supabase
    .from("cp_upsolve_queue")
    .select("problem_id, name, rating, wrong_attempts, last_verdict, last_attempt_at, source, contest_name")
    .eq("platform", CF_PLATFORM)
    .order("last_attempt_at", { ascending: false })
    .limit(QUEUE_LIMIT);
  if (error) return failure(supabaseReason(error, status));
  const rows = rowsSchema.safeParse(data);
  if (!rows.success) return failure("Supabase returned it in an unexpected shape.");
  return {
    ok: true,
    // Problems outside contests ("acmsguru-100") can't be opened in the workspace, or dismissed.
    items: rows.data.filter((row) => PROBLEM_ID.test(row.problem_id)).map((row) => ({
      problemId: row.problem_id,
      name: row.name,
      rating: row.rating,
      wrongAttempts: row.wrong_attempts,
      lastVerdict: row.last_verdict,
      lastAttemptAt: row.last_attempt_at,
      source: row.source,
      contestName: row.contest_name,
    })),
  };
}

function failure(reason: string): UpsolveLoad {
  console.error("[today] reading the upsolve queue failed:", reason);
  return { ok: false, error: `Couldn't read the upsolve queue: ${reason}` };
}
