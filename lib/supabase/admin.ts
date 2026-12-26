import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export interface AdminClientOptions {
  supabaseUrl: string;
  /** An sb_secret_ key: it acts as service_role and bypasses RLS. */
  secretKey: string;
}

/**
 * A Supabase client with the secret key, for the server's writes (the
 * Codeforces sync). The "server-only" import above makes any client
 * component that imports this file fail the build, so the key can't reach
 * a browser. It keeps no session: there is no signed-in user behind it.
 */
export function createAdminClient({ supabaseUrl, secretKey }: AdminClientOptions): SupabaseClient {
  return createClient(supabaseUrl, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
