import "server-only";
import { z } from "zod";

/** Anything shaped like `process.env`; tests pass plain objects. */
export type EnvSource = Readonly<Record<string, string | undefined>>;

export interface SupabaseEnv {
  url: string;
  publishableKey: string;
}

export interface LeetCodeEnv {
  session: string;
  csrfToken: string;
}

export interface Judge0Env {
  url: string;
  apiKey: string | null;
}

const httpUrl = z.url({ protocol: /^https?$/ });

const supabaseSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: httpUrl,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
});

/**
 * Supabase is required for every page, so a missing value is a configuration
 * error and throws with the names of the variables to set.
 */
export function readSupabaseEnv(env: EnvSource = process.env): SupabaseEnv {
  const parsed = supabaseSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  });
  if (!parsed.success) {
    const names = parsed.error.issues.map((issue) => issue.path.join(".")).join(", ");
    throw new Error(`Supabase is not configured. Set: ${names}. See .env.example.`);
  }
  return {
    url: parsed.data.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: parsed.data.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  };
}

/**
 * The Supabase user id allowed into the app. Returns null when unset or
 * malformed, which locks everyone out (fail closed).
 */
export function readOwnerUserId(env: EnvSource = process.env): string | null {
  // Supabase's `sub` claim is lowercase; normalise so a pasted uppercase id still matches.
  const parsed = z.uuid().safeParse(env.OWNER_USER_ID?.trim().toLowerCase());
  return parsed.success ? parsed.data : null;
}

/** LeetCode session cookies; null when either is missing. */
export function readLeetCodeEnv(env: EnvSource = process.env): LeetCodeEnv | null {
  const session = env.LEETCODE_SESSION?.trim();
  const csrfToken = env.LEETCODE_CSRF_TOKEN?.trim();
  if (!session || !csrfToken) return null;
  return { session, csrfToken };
}

/** Judge0 endpoint and optional key; null when the url is missing or invalid. */
export function readJudge0Env(env: EnvSource = process.env): Judge0Env | null {
  const parsed = httpUrl.safeParse(env.JUDGE0_URL?.trim());
  if (!parsed.success) return null;
  const apiKey = env.JUDGE0_API_KEY?.trim();
  return { url: parsed.data.replace(/\/+$/, ""), apiKey: apiKey ? apiKey : null };
}
