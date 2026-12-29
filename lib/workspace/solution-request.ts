import type { PendingWait, SolutionReply, SolutionRequest, SolutionState } from "@/lib/solutions/protocol";

/** The solutions route (app/api/solutions/route.ts). */
export const SOLUTIONS_ENDPOINT = "/api/solutions";

const SIGNED_OUT: SolutionReply = {
  ok: false,
  error: "You're signed out. Sign in again to save the solution.",
  retryable: false,
};
/** Commit links lead to GitHub only; the bar makes them clickable. */
const GITHUB = "https://github.com/";
const WAITS: readonly PendingWait[] = ["tests", "verdict", "busy", "retry"];

/**
 * Sends an Accepted's code to the solutions route. Its reply is checked here
 * by hand rather than with zod, which stays out of the page's bundle.
 * Rejects only when the request itself fails, or `signal` ends it.
 */
export async function requestSolution(
  input: SolutionRequest,
  fetchFn: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<SolutionReply> {
  const response = await fetchFn(SOLUTIONS_ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
    ...(signal ? { signal } : {}),
  });
  // The proxy answers 401 without a session, and 403 for a session that isn't the owner's.
  if (response.status === 401 || response.status === 403) return SIGNED_OUT;
  const body: unknown = await response.json().catch(() => null);
  if (isSolutionReply(body)) return body;
  return { ok: false, error: `The dashboard answered HTTP ${response.status}.`, retryable: true };
}

function isSolutionReply(value: unknown): value is SolutionReply {
  if (!isRecord(value)) return false;
  if (value.ok === false) return typeof value.error === "string" && typeof value.retryable === "boolean";
  return value.ok === true && typeof value.clearedFromUpsolve === "boolean" && isSolutionState(value.solution);
}

function isSolutionState(value: unknown): value is SolutionState {
  if (!isRecord(value)) return false;
  switch (value.status) {
    case "committed":
      return typeof value.url === "string" && value.url.startsWith(GITHUB) && typeof value.path === "string";
    case "pending":
      return typeof value.reason === "string" && WAITS.includes(value.wait as PendingWait);
    case "skipped":
      return typeof value.reason === "string";
    default:
      return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
