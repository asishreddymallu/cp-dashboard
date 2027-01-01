import type { EnvSource } from "@/lib/env";
import type { HttpSnapshot } from "./cloudflare";

/** Identifies the app honestly; checks never pretend to be a browser. */
export const PROBE_USER_AGENT = "cp-dashboard/0.1 (personal health check)";
export const PROBE_TIMEOUT_MS = 8_000;
const BODY_PREVIEW_CHARS = 200;

export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

/** What a single check reports; runProbe adds timing and region. */
export interface ProbeOutcome {
  ok: boolean;
  /** Short machine-readable result, e.g. "statement_fetched" or "cookie_expired". */
  verdict: string;
  message: string;
  httpStatus: number | null;
  details?: Record<string, unknown>;
}

export interface ProbeResult {
  probe: string;
  ok: boolean;
  verdict: string;
  message: string;
  httpStatus: number | null;
  details: Record<string, unknown>;
  /** Vercel region the check ran in (e.g. "bom1"), or "local" in dev. */
  region: string;
  durationMs: number;
  checkedAt: string;
}

export interface ProbeRequest {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  headers?: Record<string, string>;
  body?: string;
  /** Defaults to PROBE_TIMEOUT_MS. */
  timeoutMs?: number;
}

interface RunOptions {
  now?: () => number;
  env?: EnvSource;
}

export async function runProbe(
  probe: string,
  check: () => Promise<ProbeOutcome>,
  { now = Date.now, env = process.env }: RunOptions = {},
): Promise<ProbeResult> {
  const startedAt = now();
  let outcome: ProbeOutcome;
  try {
    outcome = await check();
  } catch (error: unknown) {
    outcome = outcomeFromError(error);
  }

  return {
    probe,
    ok: outcome.ok,
    verdict: outcome.verdict,
    message: outcome.message,
    httpStatus: outcome.httpStatus,
    details: outcome.details ?? {},
    region: env.VERCEL_REGION?.trim() || "local",
    durationMs: now() - startedAt,
    checkedAt: new Date(startedAt).toISOString(),
  };
}

function outcomeFromError(error: unknown): ProbeOutcome {
  const isTimeout =
    error instanceof DOMException && (error.name === "TimeoutError" || error.name === "AbortError");
  if (isTimeout) {
    return {
      ok: false,
      verdict: "timeout",
      message: `No response within ${PROBE_TIMEOUT_MS / 1000} s.`,
      httpStatus: null,
    };
  }

  const message = error instanceof Error ? error.message : "Unknown error";
  const cause = error instanceof Error && error.cause instanceof Error ? `: ${error.cause.message}` : "";
  return { ok: false, verdict: "network_error", message: `${message}${cause}`, httpStatus: null };
}

export function fetchWithTimeout(
  fetchFn: FetchFn,
  url: string,
  request: ProbeRequest = {},
): Promise<Response> {
  return fetchFn(url, {
    method: request.method ?? "GET",
    headers: { "user-agent": PROBE_USER_AGENT, ...request.headers },
    body: request.body,
    cache: "no-store",
    signal: AbortSignal.timeout(request.timeoutMs ?? PROBE_TIMEOUT_MS),
  });
}

/** Parses JSON text; undefined (not an exception) when it isn't JSON, so callers report the shape. */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

export async function readJson(response: Response): Promise<unknown> {
  return parseJson(await response.text());
}

export async function readSnapshot(response: Response): Promise<HttpSnapshot> {
  return { status: response.status, headers: response.headers, body: await response.text() };
}

export function previewBody(body: string): string {
  return body.slice(0, BODY_PREVIEW_CHARS);
}

export function unexpectedResponse(reply: HttpSnapshot): ProbeOutcome {
  return {
    ok: false,
    verdict: "unexpected_response",
    message: `HTTP ${reply.status} with a body this check doesn't recognise.`,
    httpStatus: reply.status,
    details: { bodyStart: previewBody(reply.body) },
  };
}
