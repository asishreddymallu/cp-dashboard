import "server-only";
import { Sandbox } from "@vercel/sandbox";
import type { RunnerSandbox } from "./sandbox-runner";

/** Where the app's functions run, and where the runner snapshot was made: a snapshot only works in its own region. */
export const RUNNER_REGION = "bom1";
/** The backstop: the runner deletes each sandbox after its click, but a lost delete still ends here. */
const SANDBOX_TIMEOUT_MS = 90_000;

/**
 * Starts sandboxes from the runner snapshot. They aren't persistent: the
 * SDK's default keeps a snapshot of every sandbox when it stops, which would
 * pile up one per click. Deployed, the SDK finds its Vercel OIDC token
 * itself; locally it reads VERCEL_OIDC_TOKEN from the environment
 * (`vercel env pull`).
 */
export function snapshotSandbox(snapshotId: string): () => Promise<RunnerSandbox> {
  return () =>
    Sandbox.create({
      source: { type: "snapshot", snapshotId },
      region: RUNNER_REGION,
      timeout: SANDBOX_TIMEOUT_MS,
      resources: { vcpus: 1 },
      persistent: false,
    });
}
