"use server";

import { after } from "next/server";
import { getOwnerSession } from "@/lib/auth/session";
import { readRunnerEnv } from "@/lib/env";
import { runCode as runCodeWith, type RunCodeResult } from "@/lib/run/run-code";
import { runInSandbox } from "@/lib/run/sandbox-runner";
import { snapshotSandbox } from "@/lib/run/vercel-sandbox";

/**
 * The workspace's Run: the owner's code against the given inputs, in a fresh
 * sandbox. The sandbox stops after the reply has gone (after()), so the
 * click only waits for the results.
 */
export async function runCode(input: unknown): Promise<RunCodeResult> {
  const runner = readRunnerEnv();
  return runCodeWith(input, {
    isOwner: async () => (await getOwnerSession()) !== null,
    run: runner
      ? (request) => runInSandbox(request, { createSandbox: snapshotSandbox(runner.snapshotId), defer: after })
      : null,
  });
}
