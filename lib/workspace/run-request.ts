import type { RunCodeResult } from "@/lib/run/run-code";

/** The run route (app/api/run/route.ts). */
export const RUN_ENDPOINT = "/api/run";

const SIGNED_OUT: RunCodeResult = { ok: false, error: "You're signed out. Sign in again to run code." };

/**
 * The workspace's Run, sent to the run route rather than as a Server Action:
 * Next runs a page's actions one at a time, so a minute-long run would hold
 * up every draft save behind it. Rejects only when the request itself fails.
 */
export async function requestRun(input: unknown, fetchFn: typeof fetch = fetch): Promise<RunCodeResult> {
  const response = await fetchFn(RUN_ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  // The proxy answers 401 without a session, and 403 for a session that isn't the owner's.
  if (response.status === 401 || response.status === 403) return SIGNED_OUT;
  const body: unknown = await response.json().catch(() => null);
  if (isRunCodeResult(body)) return body;
  return { ok: false, error: `The runner answered HTTP ${response.status}. Try again.` };
}

function isRunCodeResult(value: unknown): value is RunCodeResult {
  if (typeof value !== "object" || value === null) return false;
  const { ok, error, outcome } = value as Record<string, unknown>;
  if (ok === false) return typeof error === "string";
  return ok === true && (outcome === "ran" || outcome === "compile_error");
}
