import "server-only";
import { getOwnerSession } from "@/lib/auth/session";
import { googleProblem, readGoogleEnv, readSyncEnv } from "@/lib/env";
import { createSupabasePlannerWrites } from "@/lib/planner/store";
import { createAdminClient } from "@/lib/supabase/admin";
import type { GoogleDeps } from "./connection";
import { createSupabaseContestSyncStore } from "./contest-sync-store";
import { createSupabaseGoogleStore } from "./store";
import { createSupabaseSyncStore } from "./sync-store";
import { pushContests, pushTask, type RunDeps } from "./sync-run";

/**
 * What the Google trial runs on: the owner check, the Google settings (off on
 * previews), and the store with the secret key when the server has one
 * (without it, every call says so).
 */
export function googleDeps(): GoogleDeps {
  const client = adminClient();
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


/** The secret-key client, or null (logged) when the server has no secret key. */
function adminClient() {
  try {
    const { supabaseUrl, secretKey } = readSyncEnv();
    return createAdminClient({ supabaseUrl, secretKey });
  } catch (error: unknown) {
    console.error("[google]", error instanceof Error ? error.message : String(error));
    return null;
  }
}

/** What a Google run (the schedule, a Settings button, a push) runs on. */
export function googleRunDeps(): RunDeps {
  const client = adminClient();
  const google = readGoogleEnv();
  return {
    google,
    problem: google ? null : googleProblem(),
    store: createSupabaseGoogleStore(client),
    syncStore: createSupabaseSyncStore(client),
    contestStore: createSupabaseContestSyncStore(client),
    writes: createSupabasePlannerWrites(client),
    fetchFn: (url, init) => fetch(url, init),
    now: Date.now(),
  };
}

/** The push right after a change in Kernel: logged, never thrown, as the next scheduled run catches up. */
export async function pushTaskToGoogle(taskId: string): Promise<void> {
  try {
    const pushed = await pushTask(googleRunDeps(), taskId);
    if (!pushed.ok) console.error("[google] push:", pushed.error);
  } catch (error: unknown) {
    console.error("[google] push failed:", error instanceof Error ? error.message : String(error));
  }
}

/** The push right after a change to the Planner's rounds: logged, never thrown. */
export async function pushContestsToGoogle(ids: readonly string[] | "all"): Promise<void> {
  try {
    const pushed = await pushContests(googleRunDeps(), ids);
    if (!pushed.ok) console.error("[google] contest push:", pushed.error);
  } catch (error: unknown) {
    console.error("[google] contest push failed:", error instanceof Error ? error.message : String(error));
  }
}
