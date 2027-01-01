import "server-only";
import { getOwnerSession } from "@/lib/auth/session";
import { googleProblem, readGoogleEnv, readSyncEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import type { GoogleDeps } from "./connection";
import { createSupabaseGoogleStore } from "./store";

/**
 * What the Google trial runs on: the owner check, the Google settings (off on
 * previews), and the store with the secret key when the server has one
 * (without it, every call says so).
 */
export function googleDeps(): GoogleDeps {
  let client = null;
  try {
    const { supabaseUrl, secretKey } = readSyncEnv();
    client = createAdminClient({ supabaseUrl, secretKey });
  } catch (error: unknown) {
    console.error("[google]", error instanceof Error ? error.message : String(error));
  }
  const google = readGoogleEnv();
  return {
    isOwner: async () => (await getOwnerSession()) !== null,
    google,
    problem: google ? null : googleProblem(),
    store: createSupabaseGoogleStore(client),
    fetchFn: (url, init) => fetch(url, init),
    now: () => Date.now(),
  };
}
