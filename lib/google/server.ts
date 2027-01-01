import "server-only";
import { getOwnerSession } from "@/lib/auth/session";
import { googleProblem, readGoogleEnv, readSyncEnv } from "@/lib/env";
import { createSupabasePlannerWrites } from "@/lib/planner/store";
import { createAdminClient } from "@/lib/supabase/admin";
import type { GoogleDeps } from "./connection";
import { createSupabaseGoogleStore } from "./store";
import { createSupabaseSyncStore } from "./sync-store";
import { pushTask, type RunDeps } from "./sync-run";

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
