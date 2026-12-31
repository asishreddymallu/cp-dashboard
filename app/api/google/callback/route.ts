import { NextResponse, type NextRequest } from "next/server";
import { finishStep } from "@/lib/google/connection";
import { settingsPath } from "@/lib/google/notice";
import { PENDING_COOKIE } from "@/lib/google/oauth";
import { googleDeps } from "@/lib/google/server";

/**
 * Google → here, with a code or its error, after you allow a step of the
 * Google trial (Planner part 3, phase 0). The proxy has checked the owner's
 * session (SameSite=Lax cookies come along on this redirect), and finishStep
 * checks it again with the state and PKCE verifier. Always goes on to
 * /settings, a fixed path, so there's no open redirect.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const finished = await finishStep(
    {
      origin: request.nextUrl.origin,
      params: request.nextUrl.searchParams,
      cookie: request.cookies.get(PENDING_COOKIE)?.value,
    },
    googleDeps(),
  );
  if (finished.error !== null) console.error(`[google] ${finished.step ?? "?"}: ${finished.error}`);

  const response = NextResponse.redirect(new URL(settingsPath(finished), request.url));
  // The request is answered: its state can't be used again.
  response.cookies.set(PENDING_COOKIE, "", { path: "/", maxAge: 0 });
  response.headers.set("cache-control", "no-store");
  return response;
}
