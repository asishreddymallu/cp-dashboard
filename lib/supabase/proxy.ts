import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { decideAccess, type AccessDecision } from "@/lib/auth/access";
import { readOwnerUserId, readSupabaseEnv } from "@/lib/env";

const NO_STORE_HEADERS = ["cache-control", "expires", "pragma"] as const;

/**
 * Refreshes the Supabase session cookie, verifies the JWT and applies the
 * owner-only access decision. Called from the root proxy.ts on every request.
 */
export async function updateSession(request: NextRequest): Promise<NextResponse> {
  const { url, publishableKey } = readSupabaseEnv();
  let response = NextResponse.next({ request });

  const supabase = createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
        // Responses that set auth cookies must never be cached by a CDN.
        for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
      },
    },
  });

  // Keep getClaims() directly after createServerClient (Supabase SSR guide):
  // it refreshes an expired session and verifies the JWT signature.
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims.sub ?? null;

  const decision = decideAccess({
    pathname: request.nextUrl.pathname,
    userId,
    ownerUserId: readOwnerUserId(),
  });

  if (decision.signOut) {
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) console.error("[proxy] signing out a non-owner session failed:", error.message);
  }

  return applyDecision(decision, request, response);
}

function applyDecision(
  decision: AccessDecision,
  request: NextRequest,
  sessionResponse: NextResponse,
): NextResponse {
  if (decision.action === "allow") return sessionResponse;

  const response =
    decision.action === "redirect"
      ? NextResponse.redirect(new URL(decision.location, request.url))
      : NextResponse.json(
          { error: decision.status === 401 ? "Sign in required" : "Not allowed" },
          { status: decision.status },
        );
  return withSessionCookies(response, sessionResponse);
}

/** Carries refreshed or cleared auth cookies over to a new response. */
function withSessionCookies(target: NextResponse, source: NextResponse): NextResponse {
  for (const cookie of source.cookies.getAll()) target.cookies.set(cookie);
  for (const header of NO_STORE_HEADERS) {
    const value = source.headers.get(header);
    if (value !== null) target.headers.set(header, value);
  }
  return target;
}
