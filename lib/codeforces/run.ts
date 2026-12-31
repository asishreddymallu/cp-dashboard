import "server-only";
import { finalizeOneRound } from "@/lib/contests/standings";
import { createSupabaseContestStore } from "@/lib/contests/store";
import {
  gitHubSolutionsProblem,
  readCodeforcesAuth,
  readFriendHandles,
  readGitHubSolutionsEnv,
  readSyncEnv,
} from "@/lib/env";
import { createSolutionsRepo } from "@/lib/github/solutions-repo";
import { commitPendingSolutions } from "@/lib/solutions/save";
import { createSupabaseSolutionsStore } from "@/lib/solutions/store";
import { createAdminClient } from "@/lib/supabase/admin";
import { createCodeforcesClient } from "./api";
import { createApiSlot } from "./api-slot";
import { createSupabaseSyncStore } from "./store";
import { runCodeforcesSync, type SyncResult } from "./sync";

/** The cron route and the Today page both allow 60 s; pending commits stop starting well before. */
const RUN_LIMIT_MS = 57_000;
/** A round's final standings are read only with this long left: a big round's take seconds to arrive. */
const FINALIZE_MIN_MS = 20_000;

/**
 * Runs one Codeforces sync with the server's configuration: the cron route
 * and "Sync now" both come through here. Rejects when it isn't configured.
 * After a sync, with fresh verdicts, it commits a few pending solutions to
 * GitHub, then reads one finished round's final standings; those parts only
 * log their failures, so they never change the result.
 */
export async function syncCodeforces(): Promise<SyncResult> {
  const startedAt = Date.now();
  const { supabaseUrl, secretKey, ownerUserId } = readSyncEnv();
  const supabase = createAdminClient({ supabaseUrl, secretKey });
  const result = await runCodeforcesSync({
    store: createSupabaseSyncStore(supabase),
    // Its requests share the 2 s slot with the verdict watch and the standings fetch.
    makeClient: (deadline) => createCodeforcesClient({ deadline, reserve: createApiSlot(supabase) }),
    ownerUserId,
  });
  if (result.status === "done") {
    const github = readGitHubSolutionsEnv();
    await commitPendingSolutions({
      store: createSupabaseSolutionsStore(supabase),
      repo: github ? createSolutionsRepo(github) : null,
      setupProblem: github ? undefined : (gitHubSolutionsProblem() ?? undefined),
      deadline: startedAt + RUN_LIMIT_MS,
    });
    await finalizeStandings(supabase, startedAt + RUN_LIMIT_MS);
  }
  return result;
}

/** One finished round's final standings, for the Last round card, when the run has the time left. */
async function finalizeStandings(supabase: ReturnType<typeof createAdminClient>, runEnd: number): Promise<void> {
  if (runEnd - Date.now() < FINALIZE_MIN_MS) return;
  try {
    const store = createSupabaseContestStore(supabase);
    const handle = await store.readHandle();
    if (handle === null) return;
    const auth = readCodeforcesAuth();
    await finalizeOneRound({
      store,
      client: createCodeforcesClient({ deadline: runEnd, reserve: createApiSlot(supabase), auth: auth ?? undefined }),
      handle,
      previousHandles: await store.readPreviousHandles(),
      friends: { keyed: auth !== null, envHandles: readFriendHandles() },
    });
  } catch (error: unknown) {
    console.error("[contests] couldn't finalise a round's standings:", error instanceof Error ? error.message : String(error));
  }
}
