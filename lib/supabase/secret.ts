import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readSyncEnv } from "@/lib/env";
import { createAdminClient } from "./admin";

/**
 * A client with the secret key for a module's writes, or null when the
 * server has none (logged under `tag`, "[fitness]"): every write then says so.
 */
export function secretClient(tag: string): SupabaseClient | null {
  try {
    const { supabaseUrl, secretKey } = readSyncEnv();
    return createAdminClient({ supabaseUrl, secretKey });
  } catch (error: unknown) {
    console.error(tag, error instanceof Error ? error.message : String(error));
    return null;
  }
}
