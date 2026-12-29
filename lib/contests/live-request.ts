import type { LiveReply, LiveView } from "./live-protocol";

/** The live route (app/api/contests/live/route.ts). */
export const LIVE_ENDPOINT = "/api/contests/live";

const SIGNED_OUT: LiveReply = { ok: false, error: "You're signed out. Sign in again to follow the round.", retryable: false };

/**
 * One poll of the contest view. Its reply is checked here by hand, enough to
 * render safely, rather than with zod, which stays out of the page's bundle.
 * Rejects only when the request itself fails, or `signal` ends it.
 */
export async function requestLive(contestId: string, fetchFn: typeof fetch = fetch, signal?: AbortSignal): Promise<LiveReply> {
  const response = await fetchFn(LIVE_ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ contestId }),
    ...(signal ? { signal } : {}),
  });
  if (response.status === 401 || response.status === 403) return SIGNED_OUT;
  const body: unknown = await response.json().catch(() => null);
  if (isLiveReply(body)) return body;
  return { ok: false, error: `The dashboard answered HTTP ${response.status}.`, retryable: true };
}

function isLiveReply(value: unknown): value is LiveReply {
  if (!isRecord(value)) return false;
  if (value.ok === false) return typeof value.error === "string" && typeof value.retryable === "boolean";
  return value.ok === true && isView(value.view);
}

function isView(value: unknown): value is LiveView {
  if (!isRecord(value)) return false;
  const { contestId, name, startAt, durationS, phase, takingPart, problems, standings } = value;
  return (
    typeof contestId === "string" &&
    typeof name === "string" &&
    typeof startAt === "number" &&
    typeof durationS === "number" &&
    typeof phase === "string" &&
    typeof takingPart === "boolean" &&
    Array.isArray(problems) &&
    problems.every((problem) => isRecord(problem) && typeof problem.problemId === "string" && typeof problem.index === "string") &&
    (standings === null || (isRecord(standings) && Array.isArray(standings.lines) && Array.isArray(standings.problems)))
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
