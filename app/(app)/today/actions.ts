"use server";

import { refresh } from "next/cache";
import { getOwnerSession } from "@/lib/auth/session";
import { syncCodeforces } from "@/lib/codeforces/run";
import { runSyncNow, type SyncNowState } from "@/lib/today/sync-now";

/**
 * Sync now on the Today page: the cron job's sync, for the owner only, then
 * the page's figures again. The page's maxDuration (60 s) bounds it.
 */
export async function syncNow(): Promise<SyncNowState> {
  return runSyncNow({
    isOwner: async () => (await getOwnerSession()) !== null,
    sync: syncCodeforces,
    refresh,
    now: Date.now,
  });
}
