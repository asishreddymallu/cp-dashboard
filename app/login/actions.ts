"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { CALLBACK_PATH, LOGIN_PATH } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";

const SIGN_IN_FAILED = `${LOGIN_PATH}?error=auth`;

/** Starts GitHub OAuth through Supabase and sends the browser to GitHub. */
export async function signInWithGitHub(): Promise<void> {
  // Next.js already rejects Server Action calls whose Origin doesn't match the host.
  const origin = (await headers()).get("origin");
  if (!origin) redirect(SIGN_IN_FAILED);

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "github",
    options: { redirectTo: `${origin}${CALLBACK_PATH}` },
  });

  if (error || !data.url) {
    console.error("[login] could not start GitHub sign-in:", error?.message ?? "no url");
    redirect(SIGN_IN_FAILED);
  }
  redirect(data.url);
}
