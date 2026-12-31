"use server";

import { refresh } from "next/cache";
import { getOwnerSession } from "@/lib/auth/session";
import { syncCodeforces } from "@/lib/codeforces/run";
import { CF_PLATFORM } from "@/lib/codeforces/rows";
import { readSyncEnv } from "@/lib/env";
import {
  hidePickToday as hidePickWith,
  restorePick as restorePickWith,
  skipPick as skipPickWith,
  type ChangeDeps,
  type PickChange,
} from "@/lib/picks/change";
import { createServerPicksStore } from "@/lib/picks/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { writeFailure } from "@/lib/supabase/reason";
import { runSyncNow, type SyncNowState } from "@/lib/today/sync-now";
import {
  dismissUpsolve as dismissWith,
  restoreUpsolve as restoreWith,
  type DismissDeps,
  type UpsolveChange,
} from "@/lib/upsolve/dismiss";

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

/** cp_upsolve_dismissals, written with the secret key: the owner only reads it. */
async function dismissals<T extends { error: { message?: string } | null; status: number }>(
  write: (table: ReturnType<ReturnType<typeof createAdminClient>["from"]>) => PromiseLike<T>,
): Promise<{ error: string | null }> {
  try {
    const { supabaseUrl, secretKey } = readSyncEnv();
    const reply = await write(createAdminClient({ supabaseUrl, secretKey }).from("cp_upsolve_dismissals"));
    return { error: writeFailure(reply) };
  } catch (error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

const dismissDeps: DismissDeps = {
  isOwner: async () => (await getOwnerSession()) !== null,
  dismiss: (problemId, at) =>
    dismissals((table) =>
      table.upsert({ platform: CF_PLATFORM, problem_id: problemId, dismissed_at: at }, { onConflict: "platform,problem_id" }),
    ),
  restore: (problemId) =>
    dismissals((table) => table.delete().eq("platform", CF_PLATFORM).eq("problem_id", problemId)),
  now: () => new Date(),
};

/** Dismiss on a row of the upsolve queue: off the queue until the next wrong attempt. */
export async function dismissUpsolve(input: unknown): Promise<UpsolveChange> {
  return dismissWith(input, dismissDeps);
}

/** Undo after Dismiss: the problem goes back on the queue. */
export async function restoreUpsolve(input: unknown): Promise<UpsolveChange> {
  return restoreWith(input, dismissDeps);
}

/** What a change to Today's picks runs on: the owner check, and a store reading with the session and writing with the secret key. */
async function picksDeps(): Promise<ChangeDeps> {
  return {
    isOwner: async () => (await getOwnerSession()) !== null,
    store: await createServerPicksStore(),
    now: Date.now,
  };
}

/** Skip on a pick: the next best problem takes its slot, and this one rests for 2 weeks. */
export async function skipPick(input: unknown): Promise<PickChange> {
  return skipPickWith(input, await picksDeps());
}

/** Not today: the pick is hidden for today, with no replacement. */
export async function hidePickToday(input: unknown): Promise<PickChange> {
  return hidePickWith(input, await picksDeps());
}

/** Undo after Not today: the pick shows again. */
export async function restorePick(input: unknown): Promise<PickChange> {
  return restorePickWith(input, await picksDeps());
}
