import "server-only";
import { getOwnerSession } from "@/lib/auth/session";
import { readSyncEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ChangeDeps } from "./change";
import { createSupabasePlannerWrites } from "./store";

/**
 * What a Planner change runs on: the owner check, and writes with the secret
 * key when the server has one (without it, every write says so).
 */
export function plannerChangeDeps(): ChangeDeps {
  let write = null;
  try {
    const { supabaseUrl, secretKey } = readSyncEnv();
    write = createAdminClient({ supabaseUrl, secretKey });
  } catch (error: unknown) {
    console.error("[planner]", error instanceof Error ? error.message : String(error));
  }
  return {
    isOwner: async () => (await getOwnerSession()) !== null,
    writes: createSupabasePlannerWrites(write),
    now: () => new Date(),
  };
}
