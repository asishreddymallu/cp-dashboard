import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseReason } from "@/lib/supabase/reason";
import { CF_MIN_GAP_MS } from "./api";
import { CF_PLATFORM } from "./rows";

/**
 * The slot the sync, the verdict watch and the standings fetch share
 * (cp_take_api_slot, through the secret key): the moment (epoch ms) the next
 * Codeforces request may start, 2 s after the one before it, whichever
 * function made it. If the slot can't be read, the request goes at once and
 * the client's own 2 s spacing still holds.
 */
export function createApiSlot(supabase: SupabaseClient, now: () => number = Date.now): () => Promise<number> {
  return async () => {
    const { data, error, status } = await supabase.rpc("cp_take_api_slot", {
      p_platform: CF_PLATFORM,
      p_gap_ms: CF_MIN_GAP_MS,
    });
    const slot = typeof data === "string" ? Date.parse(data) : Number.NaN;
    if (error || Number.isNaN(slot)) {
      const reason = error ? supabaseReason(error, status) : "no time came back";
      console.error("[codeforces] couldn't take the shared API slot, so this request goes at once:", reason);
      return now();
    }
    return slot;
  };
}
