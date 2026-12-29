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

/** What the Codeforces sync needs to write to Supabase past RLS. */
export interface SyncEnv {
  supabaseUrl: string;
  secretKey: string;
  ownerUserId: string;
}

/** A shorter CRON_SECRET is treated as unset, so every sync request is refused. */
export const MIN_CRON_SECRET_LENGTH = 32;

const httpUrl = z.url({ protocol: /^https?$/ });

const supabaseSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: httpUrl,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
});

const syncSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: httpUrl,
  // A publishable key would be accepted by Supabase and then fail every write under RLS.
  SUPABASE_SECRET_KEY: z.string().regex(/^sb_secret_\S+$/),
  OWNER_USER_ID: z.uuid(),
});

/** The variable names behind the issues, never their values: some are secrets. */
function issueNames(error: z.ZodError): string {
  return [...new Set(error.issues.map((issue) => issue.path.join(".")))].join(", ");
}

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
    throw new Error(`Supabase is not configured. Set: ${issueNames(parsed.error)}. See .env.example.`);
  }
  return {
    url: parsed.data.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: parsed.data.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  };
}

/**
 * The sync writes with the secret key and fills app_owner from OWNER_USER_ID,
 * so it can't run without all three. Throws with the names to set.
 */
export function readSyncEnv(env: EnvSource = process.env): SyncEnv {
  const parsed = syncSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: env.NEXT_PUBLIC_SUPABASE_URL,
    SUPABASE_SECRET_KEY: env.SUPABASE_SECRET_KEY?.trim(),
    // Same normalisation as readOwnerUserId: Supabase's `sub` claim is lowercase.
    OWNER_USER_ID: env.OWNER_USER_ID?.trim().toLowerCase(),
  });
  if (!parsed.success) {
    throw new Error(
      `The Codeforces sync is not configured. Set: ${issueNames(parsed.error)}. See .env.example.`,
    );
  }
  return {
    supabaseUrl: parsed.data.NEXT_PUBLIC_SUPABASE_URL,
    secretKey: parsed.data.SUPABASE_SECRET_KEY,
    ownerUserId: parsed.data.OWNER_USER_ID,
  };
}

/**
 * The bearer token pg_cron sends to the sync route. Null when unset or shorter
 * than MIN_CRON_SECRET_LENGTH, which refuses every request (fail closed).
 */
export function readCronSecret(env: EnvSource = process.env): string | null {
  const secret = env.CRON_SECRET?.trim();
  return secret && secret.length >= MIN_CRON_SECRET_LENGTH ? secret : null;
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

/** Long enough that it can't be guessed: `openssl rand -base64 32` gives 44 characters. */
const MIN_CAPTURE_TOKEN_LENGTH = 32;

/** The statement userscript's bearer token; null when it's missing or too short to be safe. */
export function readCaptureToken(env: EnvSource = process.env): string | null {
  const token = env.STATEMENT_CAPTURE_TOKEN?.trim();
  return token && token.length >= MIN_CAPTURE_TOKEN_LENGTH ? token : null;
}

export interface RunnerEnv {
  /** The Vercel Sandbox snapshot with the toolchains, from scripts/sandbox-snapshot.mjs. */
  snapshotId: string;
}

const snapshotIdSchema = z.string().regex(/^snap_[A-Za-z0-9]+$/);

/** The sample runner's snapshot; null when RUNNER_SNAPSHOT_ID is missing or isn't a snapshot id. */
export function readRunnerEnv(env: EnvSource = process.env): RunnerEnv | null {
  const parsed = snapshotIdSchema.safeParse(env.RUNNER_SNAPSHOT_ID?.trim());
  return parsed.success ? { snapshotId: parsed.data } : null;
}

/** Judge0 endpoint and optional key; null when the url is missing or invalid. */
export function readJudge0Env(env: EnvSource = process.env): Judge0Env | null {
  const parsed = httpUrl.safeParse(env.JUDGE0_URL?.trim());
  if (!parsed.success) return null;
  const apiKey = env.JUDGE0_API_KEY?.trim();
  return { url: parsed.data.replace(/\/+$/, ""), apiKey: apiKey ? apiKey : null };
}

export interface GitHubSolutionsEnv {
  token: string;
  owner: string;
  repo: string;
}

/** A fine-grained personal access token: a classic ghp_ token can reach every repo. */
const FINE_GRAINED_TOKEN = /^github_pat_[A-Za-z0-9_]{20,}$/;
/** owner/name, as GitHub allows them; ".." and "." aren't repos. */
const REPO_NAME = /^([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/((?!\.{1,2}$)[A-Za-z0-9._-]{1,100})$/;

/**
 * The solutions repo and the token that commits to it (milestone 6b); null
 * when either is missing or malformed, which keeps solutions pending.
 */
export function readGitHubSolutionsEnv(env: EnvSource = process.env): GitHubSolutionsEnv | null {
  const token = env.GITHUB_SOLUTIONS_TOKEN?.trim();
  const repo = REPO_NAME.exec(env.GITHUB_SOLUTIONS_REPO?.trim() ?? "");
  if (!token || !FINE_GRAINED_TOKEN.test(token) || !repo) return null;
  return { token, owner: repo[1], repo: repo[2] };
}

/**
 * What's wrong with the GitHub settings, by variable name and never value,
 * or null when readGitHubSolutionsEnv can use them.
 */
export function gitHubSolutionsProblem(env: EnvSource = process.env): string | null {
  const token = env.GITHUB_SOLUTIONS_TOKEN?.trim();
  const repo = env.GITHUB_SOLUTIONS_REPO?.trim();
  if (!token && !repo) return "set GITHUB_SOLUTIONS_TOKEN and GITHUB_SOLUTIONS_REPO";
  const problems = [
    !token ? "set GITHUB_SOLUTIONS_TOKEN" : null,
    token && !FINE_GRAINED_TOKEN.test(token) ? "GITHUB_SOLUTIONS_TOKEN isn't a fine-grained token (github_pat_…)" : null,
    !repo ? "set GITHUB_SOLUTIONS_REPO" : null,
    repo && !REPO_NAME.test(repo) ? "GITHUB_SOLUTIONS_REPO isn't owner/name, such as someone/cp-solutions" : null,
  ].filter((problem) => problem !== null);
  return problems.length === 0 ? null : problems.join("; ");
}

/** Codeforces API keys are long random strings; shorter values are treated as unset. */
const MIN_CF_KEY_LENGTH = 16;
/** Codeforces handles: letters, digits, "_", "-" and ".", 3 to 24 characters. */
const CF_HANDLE = /^[A-Za-z0-9_.-]{3,24}$/;
/** More friends than a standings table can show sensibly. */
export const MAX_FRIEND_HANDLES = 100;

/**
 * Your Codeforces API key and secret (Codeforces → Settings → API), for
 * user.friends; null when either is missing or too short to be one.
 */
export function readCodeforcesAuth(env: EnvSource = process.env): { key: string; secret: string } | null {
  const key = env.CF_API_KEY?.trim();
  const secret = env.CF_API_SECRET?.trim();
  if (!key || !secret || key.length < MIN_CF_KEY_LENGTH || secret.length < MIN_CF_KEY_LENGTH) return null;
  return { key, secret };
}

/**
 * The friends to show without an API key: CF_FRIEND_HANDLES, handles split
 * by commas or spaces. Anything that isn't a handle is left out, each handle
 * once (whatever its case), at most MAX_FRIEND_HANDLES.
 */
export function readFriendHandles(env: EnvSource = process.env): string[] {
  const seen = new Set<string>();
  return (env.CF_FRIEND_HANDLES ?? "")
    .split(/[\s,;]+/)
    .filter((handle) => {
      const key = handle.toLowerCase();
      if (!CF_HANDLE.test(handle) || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, MAX_FRIEND_HANDLES);
}
