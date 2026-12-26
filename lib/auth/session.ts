import "server-only";
import { redirect } from "next/navigation";
import { readOwnerUserId } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { isOwner, LOGIN_PATH } from "./access";

export interface OwnerSession {
  userId: string;
  /** GitHub login for display only: user_metadata is user-editable, never use it to authorize. */
  githubLogin: string | null;
}

/**
 * Verifies the session JWT and returns it only if it belongs to the owner.
 * Server Actions, and Route Handlers that serve a signed-in user, call this
 * themselves rather than trusting the proxy alone. The routes in
 * SELF_AUTHENTICATED_PATHS (the cron sync) check their own credentials instead.
 */
export async function getOwnerSession(): Promise<OwnerSession | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims || !isOwner(claims.sub, readOwnerUserId())) return null;

  const login: unknown = claims.user_metadata?.user_name;
  return { userId: claims.sub, githubLogin: typeof login === "string" ? login : null };
}

/** For pages and layouts: redirects to /login unless the owner is signed in. */
export async function requireOwner(): Promise<OwnerSession> {
  const session = await getOwnerSession();
  if (!session) redirect(LOGIN_PATH);
  return session;
}
