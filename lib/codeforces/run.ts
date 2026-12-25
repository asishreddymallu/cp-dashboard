import "server-only";
import { readSyncEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { createCodeforcesClient } from "./api";
import { createSupabaseSyncStore } from "./store";
import { runCodeforcesSync, type SyncResult } from "./sync";

/**
 * Runs one Codeforces sync with the server's configuration: the cron route
 * and "Sync now" both come through here. Rejects when it isn't configured.
 */
export async function syncCodeforces(): Promise<SyncResult> {
  const { supabaseUrl, secretKey, ownerUserId } = readSyncEnv();
  return runCodeforcesSync({
    store: createSupabaseSyncStore(createAdminClient({ supabaseUrl, secretKey })),
    makeClient: (deadline) => createCodeforcesClient({ deadline }),
    ownerUserId,
  });
}
