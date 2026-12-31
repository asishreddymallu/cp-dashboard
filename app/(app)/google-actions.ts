"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { disconnect, runTrial, startStep } from "@/lib/google/connection";
import { PENDING_COOKIE, PENDING_MAX_AGE_MS } from "@/lib/google/oauth";
import { googleDeps } from "@/lib/google/server";
import { isGoogleStep } from "@/lib/google/steps";

/*
 * The Google trial's actions, for the settings page (Planner part 3, phase
 * 0). Each checks the owner itself (lib/google/connection.ts); the refresh
 * token never leaves the server.
 */

/** Sends you to Google to allow `step`; it comes back only with what went wrong before leaving. */
export async function connectGoogle(step: unknown): Promise<{ error: string }> {
  if (!isGoogleStep(step)) return { error: "That isn't a step of the Google trial." };
  // The page's own origin, which a server action's POST always carries: Google must know its callback.
  const origin = (await headers()).get("origin");
  const started = await startStep(step, origin, googleDeps());
  if (!started.ok) return { error: started.error };

  (await cookies()).set(PENDING_COOKIE, started.cookie, {
    httpOnly: true,
    secure: started.secure,
    // Lax: sent when Google sends you back to the callback, not with other sites' requests.
    sameSite: "lax",
    path: "/",
    maxAge: PENDING_MAX_AGE_MS / 1000,
  });
  redirect(started.url);
}

export async function runGoogleTrial(): Promise<{ ok: true } | { ok: false; error: string }> {
  return runTrial(googleDeps());
}

export async function disconnectGoogle(): Promise<{ ok: true; note: string | null } | { ok: false; error: string }> {
  return disconnect(googleDeps());
}
