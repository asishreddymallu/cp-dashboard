import { after } from "next/server";
import { getOwnerSession } from "@/lib/auth/session";
import { readRunnerEnv } from "@/lib/env";
import { checkJsonPost } from "@/lib/http/json-post";
import { runCode } from "@/lib/run/run-code";
import { runInSandbox } from "@/lib/run/sandbox-runner";
import { snapshotSandbox } from "@/lib/run/vercel-sandbox";

/** A run is at most about a minute: a 30 s compile, 20 s of tests, and the sandbox's start (lib/run/limits.ts). */
export const maxDuration = 90;

/**
 * The workspace's Run: the owner's code against the given inputs, in a fresh
 * sandbox. A route rather than a Server Action, so draft saves (actions) don't
 * queue behind it. The proxy needs a session here; runCode checks it's the
 * owner's. The sandbox is deleted after the reply has gone (after()).
 */
export async function POST(request: Request): Promise<Response> {
  const refused = checkJsonPost(request);
  if (refused) return Response.json({ ok: false, error: refused.error }, { status: refused.status });

  const input: unknown = await request.json().catch(() => null);
  const runner = readRunnerEnv();
  const result = await runCode(input, {
    isOwner: async () => (await getOwnerSession()) !== null,
    run: runner
      ? (run) => runInSandbox(run, { createSandbox: snapshotSandbox(runner.snapshotId), defer: after })
      : null,
  });
  return Response.json(result);
}
