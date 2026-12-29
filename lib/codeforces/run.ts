import "server-only";
import { gitHubSolutionsProblem, readGitHubSolutionsEnv, readSyncEnv } from "@/lib/env";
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

/**
 * Runs one Codeforces sync with the server's configuration: the cron route
 * and "Sync now" both come through here. Rejects when it isn't configured.
 * After a sync, with fresh verdicts, it commits a few pending solutions to
 * GitHub; that part only logs its failures, so it never changes the result.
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
  }
  return result;
}
