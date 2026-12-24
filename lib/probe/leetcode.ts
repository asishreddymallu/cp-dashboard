import { z } from "zod";
import type { LeetCodeEnv } from "@/lib/env";
import { cloudflareOutcome, detectCloudflareBlock, type HttpSnapshot } from "./cloudflare";
import {
  fetchWithTimeout,
  parseJson,
  readSnapshot,
  unexpectedResponse,
  type FetchFn,
  type ProbeOutcome,
} from "./run";

export const LEETCODE_GRAPHQL_URL = "https://leetcode.com/graphql/";
const LEETCODE_ORIGIN = "https://leetcode.com";
const USER_STATUS_QUERY = "query userStatus { userStatus { isSignedIn username } }";

export const COOKIE_EXPIRED_MESSAGE =
  "LeetCode no longer accepts this session. Copy fresh LEETCODE_SESSION and " +
  "LEETCODE_CSRF_TOKEN cookies from leetcode.com, update them in .env.local and Vercel, " +
  "then redeploy.";

const replySchema = z.union([
  z.object({
    data: z.object({
      userStatus: z.object({ isSignedIn: z.boolean(), username: z.string().nullish() }),
    }),
  }),
  z.object({ errors: z.array(z.object({ message: z.string() })).min(1) }),
]);

/**
 * Submit-readiness: does LeetCode accept the session cookie from this server?
 * Read-only; nothing is submitted. Cookie values never appear in the result.
 */
export async function probeLeetCodeAuth(
  env: LeetCodeEnv | null,
  fetchFn: FetchFn = fetch,
): Promise<ProbeOutcome> {
  if (!env) {
    return {
      ok: false,
      verdict: "not_configured",
      message: "Set LEETCODE_SESSION and LEETCODE_CSRF_TOKEN to run this check.",
      httpStatus: null,
    };
  }

  const response = await fetchWithTimeout(fetchFn, LEETCODE_GRAPHQL_URL, {
    method: "POST",
    headers: leetCodeHeaders(env),
    body: JSON.stringify({ operationName: "userStatus", query: USER_STATUS_QUERY, variables: {} }),
  });
  return summarizeReply(await readSnapshot(response));
}

function leetCodeHeaders({ session, csrfToken }: LeetCodeEnv): Record<string, string> {
  return {
    "content-type": "application/json",
    cookie: `LEETCODE_SESSION=${session}; csrftoken=${csrfToken}`,
    "x-csrftoken": csrfToken,
    referer: `${LEETCODE_ORIGIN}/`,
    origin: LEETCODE_ORIGIN,
  };
}

function summarizeReply(reply: HttpSnapshot): ProbeOutcome {
  const block = detectCloudflareBlock(reply);
  if (block) return cloudflareOutcome(block, reply.status);

  const parsed = replySchema.safeParse(parseJson(reply.body));
  if (!parsed.success) return unexpectedResponse(reply);

  if ("errors" in parsed.data) {
    return {
      ok: false,
      verdict: "graphql_error",
      message: parsed.data.errors[0]?.message ?? "GraphQL error",
      httpStatus: reply.status,
    };
  }

  const { isSignedIn, username } = parsed.data.data.userStatus;
  if (!isSignedIn) {
    return {
      ok: false,
      verdict: "cookie_expired",
      message: COOKIE_EXPIRED_MESSAGE,
      httpStatus: reply.status,
    };
  }

  return {
    ok: true,
    verdict: "signed_in",
    message: `LeetCode accepts this session from this server (signed in as ${username ?? "unknown"}).`,
    httpStatus: reply.status,
    details: { username: username ?? null },
  };
}
