import "server-only";
import { readSyncEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { createSupabasePicksStore, type PicksStore } from "./store";

/**
 * The picks' store for a request: reads with the signed-in session (RLS), and
 * writes with the secret key when the server has one. Without it picks can be
 * read but not made, and the store says so when a write is tried.
 */
export async function createServerPicksStore(): Promise<PicksStore> {
  let write = null;
  try {
    const { supabaseUrl, secretKey } = readSyncEnv();
    write = createAdminClient({ supabaseUrl, secretKey });
  } catch (error: unknown) {
    console.error("[picks]", error instanceof Error ? error.message : String(error));
  }
  return createSupabasePicksStore({ read: await createClient(), write });
}
