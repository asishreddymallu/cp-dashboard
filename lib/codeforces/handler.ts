import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import type { SyncResult } from "./sync";

const NO_STORE = { "cache-control": "no-store" } as const;
const BEARER = /^Bearer\s+(.+)$/i;

/** What a scheduled run says: another run holds its lease, or it ran, well or not. */
type RouteResult = { status: "busy" } | { status: "done"; ok: boolean };

export interface SyncRouteOptions<R extends RouteResult = SyncResult> {
  /** The shared secret, or null when unset, which refuses every request. */
  readSecret: () => string | null;
  sync: () => Promise<R>;
  /** Names the sync in logs. */
  label?: string;
}

/**
 * POST handler for the scheduled sync. pg_cron calls it through pg_net with
 * `Authorization: Bearer <CRON_SECRET>` and no session, so the secret is the
 * only way in (the proxy lets this path through to check it).
 *
 * 200 synced or nothing due · 409 another run holds the lease · 502 a
 * resource failed (details in the body and cp_sync_state) · 401 wrong or
 * missing secret · 500 not configured, or the run itself failed.
 */
export function syncRouteHandler<R extends RouteResult>({ readSecret, sync, label = "Codeforces" }: SyncRouteOptions<R>) {
  return async function POST(request: Request): Promise<NextResponse> {
    const secret = readSecret();
    if (secret === null) {
      console.error("[sync] CRON_SECRET is unset or shorter than 32 characters, so every sync request is refused.");
      return reply({ error: "The sync isn't configured: set CRON_SECRET." }, 500);
    }
    if (!carriesSecret(request, secret)) return reply({ error: "Missing or wrong secret." }, 401);

    let result: R;
    try {
      result = await sync();
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[sync] the ${label} sync failed:`, message);
      return reply({ error: message }, 500);
    }

    if (result.status === "busy") return reply({ status: "busy", message: "Another sync is running." }, 409);
    return reply(result, result.ok ? 200 : 502);
  };
}

function reply(body: unknown, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

function carriesSecret(request: Request, secret: string): boolean {
  const token = BEARER.exec(request.headers.get("authorization") ?? "")?.[1]?.trim();
  return token !== undefined && sameSecret(token, secret);
}

/** Compares SHA-256 digests, so neither the time taken nor the length gives the secret away. */
function sameSecret(given: string, expected: string): boolean {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(given), digest(expected));
}
