import "server-only";
import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { readSupabaseEnv } from "@/lib/env";

/**
 * Supabase client for Server Components, Route Handlers and Server Actions.
 * Create one per request; never share it across requests.
 */
export async function createClient(): Promise<SupabaseClient> {
  // Supabase reads Date.now() when it loads the session (token expiry check).
  // With Partial Prefetching, cookies() can resolve during a prefetch
  // prerender, where an uncached clock read is an error. io() holds us back
  // until a real request; it resolves immediately in requests and actions.
  await io();
  const cookieStore = await cookies();
  const { url, publishableKey } = readSupabaseEnv();

  return createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server Components can't write cookies. That is expected: the proxy
          // refreshes the session on every request before rendering starts.
        }
      },
    },
  });
}
