import type { WatchedSubmission, WatchReply, WatchRequest } from "@/lib/codeforces/watch-protocol";

/** The watch route (app/api/submissions/watch/route.ts). */
export const WATCH_ENDPOINT = "/api/submissions/watch";

const SIGNED_OUT: WatchReply = {
  ok: false,
  error: "You're signed out. Sign in again to watch for the verdict.",
  retryable: false,
  since: null,
};
/** Submission links lead to Codeforces only; the bar makes them clickable. */
const CODEFORCES = "https://codeforces.com/";

/**
 * One check of the verdict watch, sent to the watch route. Its reply is
 * checked here by hand rather than with zod, which stays out of the page's
 * bundle. Rejects only when the request itself fails, or `signal` ends it.
 */
export async function requestWatch(
  input: WatchRequest,
  fetchFn: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<WatchReply> {
  const response = await fetchFn(WATCH_ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
    ...(signal ? { signal } : {}),
  });
  // The proxy answers 401 without a session, and 403 for a session that isn't the owner's.
  if (response.status === 401 || response.status === 403) return SIGNED_OUT;
  const body: unknown = await response.json().catch(() => null);
  if (isWatchReply(body)) return body;
  return { ok: false, error: `The dashboard answered HTTP ${response.status}.`, retryable: true, since: null };
}

function isWatchReply(value: unknown): value is WatchReply {
  if (!isRecord(value)) return false;
  if (value.ok === false) {
    return typeof value.error === "string" && typeof value.retryable === "boolean" && isWholeOrNull(value.since);
  }
  return (
    value.ok === true &&
    typeof value.handle === "string" &&
    isWhole(value.since) &&
    typeof value.saved === "boolean" &&
    (value.submission === null || isWatchedSubmission(value.submission))
  );
}

function isWatchedSubmission(value: unknown): value is WatchedSubmission {
  if (!isRecord(value)) return false;
  const { id, verdict, passedTestCount, timeMs, memoryKb, url, pretests } = value;
  return (
    isWhole(id) &&
    (verdict === null || typeof verdict === "string") &&
    isWhole(passedTestCount) &&
    isWhole(timeMs) &&
    isWhole(memoryKb) &&
    typeof url === "string" &&
    url.startsWith(CODEFORCES) &&
    typeof pretests === "boolean"
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isWhole(value: unknown): value is number {
  return Number.isInteger(value);
}

function isWholeOrNull(value: unknown): boolean {
  return value === null || isWhole(value);
}
