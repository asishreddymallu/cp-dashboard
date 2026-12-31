import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { CF_PLATFORM } from "@/lib/codeforces/rows";
import { supabaseReason } from "@/lib/supabase/reason";

const rowsSchema = z.array(z.object({ new_rating: z.number().int() }));

/**
 * Your Codeforces rating after your latest rated round, read with the
 * signed-in session so RLS applies; null while you're unrated. Throws when it
 * can't be read, so what's made from it (a day of picks) isn't made from a
 * rating that merely looked missing.
 */
export async function readCurrentRating(supabase: SupabaseClient): Promise<number | null> {
  const { data, error, status } = await supabase
    .from("cp_rating_changes")
    .select("new_rating")
    .eq("platform", CF_PLATFORM)
    .order("rated_at", { ascending: false })
    .limit(1);
  if (error) throw new Error(`Supabase couldn't read your rating: ${supabaseReason(error, status)}`);
  const rows = rowsSchema.safeParse(data);
  if (!rows.success) throw new Error("Supabase returned your rating in an unexpected shape.");
  return rows.data[0]?.new_rating ?? null;
}

/**
 * The same, for a page that does without a rating when it can't have one:
 * null while you're unrated, or when it can't be read (logged).
 */
export async function loadCurrentRating(supabase: SupabaseClient): Promise<number | null> {
  try {
    return await readCurrentRating(supabase);
  } catch (error: unknown) {
    console.error("[rating]", error instanceof Error ? error.message : String(error));
    return null;
  }
}
