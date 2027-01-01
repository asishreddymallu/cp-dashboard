import { NextResponse, type NextRequest } from "next/server";
import { finishStep } from "@/lib/google/connection";
import { NOTICE_COOKIE, NOTICE_MAX_AGE_MS, noticeToCookie } from "@/lib/google/notice";
import { PENDING_COOKIE } from "@/lib/google/oauth";
import { googleDeps } from "@/lib/google/server";

/** Where the callback always goes on to: a fixed path, so there's no open redirect. */
const SETTINGS_PATH = "/settings";

/**
 * Google → here, with a code or its error, after you allow a step of the
 * Google trial (Planner part 3, phase 0). The proxy has checked the owner's
 * session (SameSite=Lax cookies come along on this redirect), and finishStep
 * checks it again with the state and PKCE verifier. How it went reaches
 * /settings in an httpOnly cookie, never in the address.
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

  const response = NextResponse.redirect(new URL(SETTINGS_PATH, request.url));
  // The request is answered: its state can't be used again.
  response.cookies.set(PENDING_COOKIE, "", { path: "/", maxAge: 0 });
  response.cookies.set(NOTICE_COOKIE, noticeToCookie(finished, Date.now()), {
    httpOnly: true,
    secure: request.nextUrl.protocol === "https:",
    sameSite: "lax",
    path: SETTINGS_PATH,
    maxAge: NOTICE_MAX_AGE_MS / 1000,
  });
  response.headers.set("cache-control", "no-store");
  return response;
}
