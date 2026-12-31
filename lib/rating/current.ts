import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { CF_PLATFORM } from "@/lib/codeforces/rows";
import { supabaseReason } from "@/lib/supabase/reason";

const rowsSchema = z.array(z.object({ new_rating: z.number().int() }));

/**
 * Your Codeforces rating after your latest rated round, read with the
 * signed-in session so RLS applies; null while you're unrated, or when it
 * can't be read (logged), so a page falls back to what it does without one.
 */
export async function loadCurrentRating(supabase: SupabaseClient): Promise<number | null> {
  const { data, error, status } = await supabase
    .from("cp_rating_changes")
    .select("new_rating")
    .eq("platform", CF_PLATFORM)
    .order("rated_at", { ascending: false })
    .limit(1);
  if (error) {
    console.error("[rating] reading your rating failed:", supabaseReason(error, status));
    return null;
  }
  const rows = rowsSchema.safeParse(data);
  if (!rows.success) {
    console.error("[rating] Supabase returned your rating in an unexpected shape.");
    return null;
  }
  return rows.data[0]?.new_rating ?? null;
}
