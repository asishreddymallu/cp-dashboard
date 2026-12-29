import { getOwnerSession } from "@/lib/auth/session";
import { gitHubSolutionsProblem, readGitHubSolutionsEnv, readSyncEnv, type SyncEnv } from "@/lib/env";
import { createSolutionsRepo } from "@/lib/github/solutions-repo";
import { checkJsonPost } from "@/lib/http/json-post";
import type { SolutionReply } from "@/lib/solutions/protocol";
import { saveSolution } from "@/lib/solutions/save";
import { createSupabaseSolutionsStore } from "@/lib/solutions/store";
import { createAdminClient } from "@/lib/supabase/admin";

/** A few Supabase calls, then up to four GitHub calls of 10 s at most. */
export const maxDuration = 60;

const NO_STORE = { "cache-control": "no-store" } as const;

/**
 * Saves an Accepted's code to the solutions repo: the workspace posts the
 * code it pressed Submit with once the verdict watch has saved the Accepted.
 * The proxy needs a session here; saveSolution checks it's the owner's.
 */
export async function POST(request: Request): Promise<Response> {
  const refused = checkJsonPost(request);
  if (refused) {
    const reply: SolutionReply = { ok: false, error: refused.error, retryable: false };
    return Response.json(reply, { status: refused.status, headers: NO_STORE });
  }

  const input: unknown = await request.json().catch(() => null);
  const env = writeEnv();
  const github = readGitHubSolutionsEnv();
  const reply = await saveSolution(input, {
    isOwner: async () => (await getOwnerSession()) !== null,
    connect: env
      ? () => ({
          store: createSupabaseSolutionsStore(createAdminClient(env)),
          repo: github ? createSolutionsRepo(github) : null,
          setupProblem: github ? undefined : githubProblem(),
        })
      : null,
  });
  return Response.json(reply, { headers: NO_STORE });
}

/** What's wrong with the GitHub settings, logged by name when they're set but unusable. */
function githubProblem(): string | undefined {
  const problem = gitHubSolutionsProblem() ?? undefined;
  if (problem && (process.env.GITHUB_SOLUTIONS_TOKEN || process.env.GITHUB_SOLUTIONS_REPO)) {
    console.error("[solutions]", problem);
  }
  return problem;
}

/** The server's write settings. Null, logged by name, when unset. */
function writeEnv(): SyncEnv | null {
  try {
    return readSyncEnv();
  } catch (error: unknown) {
    console.error("[solutions]", error instanceof Error ? error.message : String(error));
    return null;
  }
}
