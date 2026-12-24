"use server";

import { redirect } from "next/navigation";
import { LOGIN_PATH } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";

/** Ends the session in this browser only; other devices stay signed in. */
export async function signOut(): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut({ scope: "local" });
  if (error) console.error("[sign-out] failed:", error.message);
  redirect(LOGIN_PATH);
}
