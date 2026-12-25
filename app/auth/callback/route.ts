import { NextResponse, type NextRequest } from "next/server";
import { HOME_PATH, LOGIN_PATH } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";

/**
 * GitHub → Supabase → here with a one-time code. Swap it for a session and go
 * to Today; the proxy then checks the session belongs to the owner.
 * Always redirects to a fixed path, so there is no open redirect.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const code = request.nextUrl.searchParams.get("code");

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(HOME_PATH, request.url));
    console.error("[auth/callback] code exchange failed:", error.message);
  }

  return NextResponse.redirect(new URL(`${LOGIN_PATH}?error=auth`, request.url));
}
