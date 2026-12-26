import type { SyncResource } from "@/lib/codeforces/store";
import type { SyncResult } from "@/lib/codeforces/sync";

export type SyncNowTone = "idle" | "ok" | "bad" | "muted";

/** What the Sync now button says after a run. */
export interface SyncNowState {
  tone: SyncNowTone;
  message: string;
  /** When the result came back: a new value replays the message's entrance. */
  at: number;
}

export const SYNC_NOW_IDLE: SyncNowState = { tone: "idle", message: "", at: 0 };

/** How the page names each part of the sync. */
export const RESOURCE_LABELS: Readonly<Record<SyncResource, string>> = {
  submissions: "Submissions",
  rating: "Rating history",
  contests: "Contest list",
  problemset: "Problemset",
};

const LIST = new Intl.ListFormat("en-GB", { type: "conjunction" });

export function describeSyncResult(result: SyncResult, at: number): SyncNowState {
  if (result.status === "busy") {
    return { tone: "muted", message: "A sync is already running. Try again in a minute.", at };
  }
  const failed = result.resources.flatMap((outcome) =>
    outcome.status === "failed" ? [outcome.resource] : [],
  );
  if (failed.length === 0) return { tone: "ok", message: "Synced", at };

  const names = failed.map((resource, index) =>
    index === 0 ? RESOURCE_LABELS[resource] : RESOURCE_LABELS[resource].toLowerCase(),
  );
  return { tone: "bad", message: `${LIST.format(names)} didn't sync`, at };
}

export interface SyncNowDeps {
  isOwner: () => Promise<boolean>;
  sync: () => Promise<SyncResult>;
  /** Re-renders the page's dynamic parts (next/cache's refresh in the Server Action). */
  refresh: () => void;
  now: () => number;
}

/**
 * The Sync now action: the cron job's sync, run for the owner. After a run
 * the page re-renders, so the tiles and any failure reasons are fresh.
 */
export async function runSyncNow({ isOwner, sync, refresh, now }: SyncNowDeps): Promise<SyncNowState> {
  if (!(await isOwner())) return { tone: "bad", message: "Sign in as the owner to sync.", at: now() };

  let result: SyncResult;
  try {
    result = await sync();
  } catch (error: unknown) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error("[sync-now] the Codeforces sync failed:", reason);
    return { tone: "bad", message: `The sync couldn't run: ${reason}`, at: now() };
  }

  if (result.status === "done") refresh();
  return describeSyncResult(result, now());
}

/**
 * The action as the button calls it. A request that fails on the way (a
 * dropped connection, a 504, a redeploy that no longer knows the action)
 * rejects, and useActionState would rethrow that while rendering and take
 * down the whole page. This says so instead: the sync may still have run.
 */
export function catchRequestFailure(
  action: () => Promise<SyncNowState>,
  now: () => number = Date.now,
): () => Promise<SyncNowState> {
  return async () => {
    try {
      return await action();
    } catch (error: unknown) {
      console.error("[sync-now] the request failed:", error);
      return { tone: "bad", message: "The server didn't reply. Reload the page to see whether it synced.", at: now() };
    }
  };
}
