import { getOwnerSession } from "@/lib/auth/session";
import { createCodeforcesClient } from "@/lib/codeforces/api";
import { createApiSlot } from "@/lib/codeforces/api-slot";
import { createSupabaseSyncStore } from "@/lib/codeforces/store";
import { checkSubmission, WATCH_BUDGET_MS } from "@/lib/codeforces/watch";
import type { WatchReply } from "@/lib/codeforces/watch-protocol";
import { readSyncEnv, type SyncEnv } from "@/lib/env";
import { checkJsonPost } from "@/lib/http/json-post";
import { createAdminClient } from "@/lib/supabase/admin";

/** A check is one Codeforces call, its retries done within WATCH_BUDGET_MS, then a write or two. */
export const maxDuration = 20;

const NO_STORE = { "cache-control": "no-store" } as const;

/**
 * One check of the workspace's verdict watch: while a submission is pending,
 * the page asks every few seconds (lib/workspace/verdict-watch.ts). The proxy
 * needs a session here; checkSubmission checks it's the owner's.
 */
export async function POST(request: Request): Promise<Response> {
  const refused = checkJsonPost(request);
  if (refused) {
    const reply: WatchReply = { ok: false, error: refused.error, retryable: false, since: null };
    return Response.json(reply, { status: refused.status, headers: NO_STORE });
  }

  const input: unknown = await request.json().catch(() => null);
  const env = writeEnv();
  const reply = await checkSubmission(input, {
    isOwner: async () => (await getOwnerSession()) !== null,
    connect: env
      ? () => {
          const supabase = createAdminClient(env);
          return {
            store: createSupabaseSyncStore(supabase),
            // The check shares the 2 s slot with the sync and the standings fetch.
            client: createCodeforcesClient({ deadline: Date.now() + WATCH_BUDGET_MS, reserve: createApiSlot(supabase) }),
          };
        }
      : null,
  });
  return Response.json(reply, { headers: NO_STORE });
}

/** The sync's settings: the watch saves verdicts as the sync does. Null, logged by name, when unset. */
function writeEnv(): SyncEnv | null {
  try {
    return readSyncEnv();
  } catch (error: unknown) {
    console.error("[watch]", error instanceof Error ? error.message : String(error));
    return null;
  }
}
