/**
 * Owner-only access rules, kept free of Next.js and Supabase so they can be
 * unit-tested. The proxy applies the decision. Server actions and the route
 * handlers that serve a signed-in user re-check ownership through
 * lib/auth/session.ts; SELF_AUTHENTICATED_PATHS check their own credentials.
 */

export const LOGIN_PATH = "/login";
export const CALLBACK_PATH = "/auth/callback";
export const HOME_PATH = "/today";
export const NOT_ALLOWED_PATH = `${LOGIN_PATH}?error=not_allowed`;

/**
 * Paths that skip the session check, exact paths only. pg_cron calls the sync
 * with a bearer secret and no cookies; the userscript posts statements and
 * registrations with its own bearer token; and the userscript itself holds no secrets, and Violentmonkey
 * fetches it without cookies.
 */
export const SELF_AUTHENTICATED_PATHS: ReadonlySet<string> = new Set([
  "/api/sync/codeforces",
  "/api/sync/google",
  "/api/sync/prices",
  "/api/statements",
  "/api/contests/registrations",
  "/capture.user.js",
]);

/**
 * Pages anyone may read, signed in or not, exact paths only: the privacy
 * page, which Google's consent screen links to for the Planner's Google trial.
 */
export const PUBLIC_PATHS: ReadonlySet<string> = new Set(["/privacy"]);

export type AccessDecision =
  | { action: "allow"; signOut: boolean }
  | { action: "redirect"; location: string; signOut: boolean }
  | { action: "deny"; status: 401 | 403; signOut: boolean };

export interface AccessRequest {
  pathname: string;
  /** `sub` claim of a verified Supabase JWT, or null when signed out. */
  userId: string | null;
  /** OWNER_USER_ID, or null when unset (then nobody is the owner). */
  ownerUserId: string | null;
}

export function isOwner(userId: string | null, ownerUserId: string | null): boolean {
  return userId !== null && ownerUserId !== null && userId === ownerUserId;
}

function isApiPath(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

export function decideAccess({ pathname, userId, ownerUserId }: AccessRequest): AccessDecision {
  // The callback swaps an OAuth code for a session; signing out here would
  // race with the cookies it is about to set. The next request is checked.
  if (pathname === CALLBACK_PATH) return { action: "allow", signOut: false };
  if (SELF_AUTHENTICATED_PATHS.has(pathname)) return { action: "allow", signOut: false };
  if (PUBLIC_PATHS.has(pathname)) return { action: "allow", signOut: false };

  const isLogin = pathname === LOGIN_PATH;
  const isApi = isApiPath(pathname);

  if (userId === null) {
    if (isLogin) return { action: "allow", signOut: false };
    if (isApi) return { action: "deny", status: 401, signOut: false };
    return { action: "redirect", location: LOGIN_PATH, signOut: false };
  }

  if (isOwner(userId, ownerUserId)) {
    if (isLogin) return { action: "redirect", location: HOME_PATH, signOut: false };
    return { action: "allow", signOut: false };
  }

  // Signed in, but not as the owner: clear this browser's session cookies.
  if (isLogin) return { action: "allow", signOut: true };
  if (isApi) return { action: "deny", status: 403, signOut: true };
  return { action: "redirect", location: NOT_ALLOWED_PATH, signOut: true };
}
