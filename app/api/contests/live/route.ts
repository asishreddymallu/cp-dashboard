import { getOwnerSession } from "@/lib/auth/session";
import { createCodeforcesClient } from "@/lib/codeforces/api";
import { createApiSlot } from "@/lib/codeforces/api-slot";
import { createSupabaseSyncStore } from "@/lib/codeforces/store";
import { liveState } from "@/lib/contests/live";
import type { LiveReply } from "@/lib/contests/live-protocol";
import { createSupabaseContestStore } from "@/lib/contests/store";
import { readCodeforcesAuth, readFriendHandles, readSyncEnv, type SyncEnv } from "@/lib/env";
import { checkJsonPost } from "@/lib/http/json-post";
import { createAdminClient } from "@/lib/supabase/admin";

/** Codeforces calls end within this; a big round's standings take a few seconds of it. */
const LIVE_BUDGET_MS = 45_000;
export const maxDuration = 60;

const NO_STORE = { "cache-control": "no-store" } as const;

/**
 * One poll of a round's contest view: the page asks every 30 s while it's
 * open and visible. The proxy needs a session here; liveState checks it's
 * the owner's.
 */
export async function POST(request: Request): Promise<Response> {
  const refused = checkJsonPost(request);
  if (refused) {
    const reply: LiveReply = { ok: false, error: refused.error, retryable: false };
    return Response.json(reply, { status: refused.status, headers: NO_STORE });
  }

  const input: unknown = await request.json().catch(() => null);
  const env = writeEnv();
  const reply = await liveState(input, {
    isOwner: async () => (await getOwnerSession()) !== null,
    connect: env
      ? () => {
          const supabase = createAdminClient(env);
          const auth = readCodeforcesAuth();
          return {
            store: createSupabaseContestStore(supabase),
            watchStore: createSupabaseSyncStore(supabase),
            // Its requests share the 2 s slot with the sync and the verdict watch.
            client: createCodeforcesClient({
              deadline: Date.now() + LIVE_BUDGET_MS,
              reserve: createApiSlot(supabase),
              auth: auth ?? undefined,
            }),
            friends: { keyed: auth !== null, envHandles: readFriendHandles() },
          };
        }
      : null,
  });
  return Response.json(reply, { headers: NO_STORE });
}

function writeEnv(): SyncEnv | null {
  try {
    return readSyncEnv();
  } catch (error: unknown) {
    console.error("[contests]", error instanceof Error ? error.message : String(error));
    return null;
  }
}
