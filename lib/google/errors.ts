import { z } from "zod";
import type { GoogleFailure } from "./oauth";

/*
 * How the Google trial reads Google's refusals (Planner part 3, phase 0):
 * "blocked" is Google saying no to this account (what the trial is for),
 * "error" is anything else, Kernel's own setup included, and "not allowed"
 * is a step you haven't allowed. Google's own words are always kept.
 */

export type CheckStatus = "works" | "blocked" | "error" | "not_allowed";

/** Google's error, exactly as it gave it. */
export interface GoogleError {
  /** The HTTP status, or null when there was no reply. */
  httpStatus: number | null;
  /** Google's status, like PERMISSION_DENIED. */
  status: string | null;
  /** The most specific reason Google gave, like SERVICE_DISABLED, forbidden or admin_policy_enforced. */
  reason: string | null;
  message: string;
}

export interface Sorted {
  status: Exclude<CheckStatus, "works">;
  /** One sentence, in Kernel's words. */
  summary: string;
  google: GoogleError;
}

const apiErrorSchema = z.object({
  error: z.object({
    message: z.string().optional(),
    status: z.string().optional(),
    errors: z.array(z.object({ reason: z.string().optional() })).optional(),
    details: z.array(z.object({ "@type": z.string().optional(), reason: z.string().optional() })).optional(),
  }),
});

/** The API isn't turned on in Kernel's Google Cloud project: Kernel's setup, not IITH. */
const SETUP_REASONS: ReadonlySet<string> = new Set(["SERVICE_DISABLED", "accessNotConfigured"]);
/** The access token lacks the scope: the step wasn't allowed after all. */
const SCOPE_REASONS: ReadonlySet<string> = new Set(["ACCESS_TOKEN_SCOPE_INSUFFICIENT", "insufficientPermissions"]);
/** Google Calendar answers its usage limits with 403 too: Google's limits, not IITH saying no. */
const LIMIT_REASONS: ReadonlySet<string> = new Set([
  "rateLimitExceeded",
  "userRateLimitExceeded",
  "dailyLimitExceeded",
  "quotaExceeded",
  "usageLimits",
  "RATE_LIMIT_EXCEEDED",
]);

export const BLOCKED_SUMMARY = "Google refused: IITH's settings may not allow this.";

/** A Google API's refusal, sorted: `api` names the API for a setup problem ("Google Calendar API"). */
export function sortApiError(httpStatus: number, body: unknown, api: string): Sorted {
  const parsed = apiErrorSchema.safeParse(body);
  if (!parsed.success) {
    return {
      status: "error",
      summary: `Google answered HTTP ${httpStatus}.`,
      google: { httpStatus, status: null, reason: null, message: "The reply wasn't Google's JSON." },
    };
  }
  const { error } = parsed.data;
  const infoReason = error.details?.find((detail) => detail["@type"]?.endsWith("google.rpc.ErrorInfo"))?.reason;
  const listedReason = error.errors?.[0]?.reason;
  const reasons = [infoReason, listedReason].filter((reason) => reason !== undefined);
  const google = { httpStatus, status: error.status ?? null, reason: infoReason ?? listedReason ?? null, message: error.message ?? "" };

  if (reasons.some((reason) => SETUP_REASONS.has(reason))) {
    return {
      status: "error",
      summary: `The ${api} isn't turned on in Kernel's Google Cloud project: turn it on, then run the trial again.`,
      google,
    };
  }
  if (reasons.some((reason) => SCOPE_REASONS.has(reason))) {
    return { status: "not_allowed", summary: "Google says this step's access wasn't granted: press Allow again.", google };
  }
  if (reasons.some((reason) => LIMIT_REASONS.has(reason))) {
    return { status: "error", summary: "Google's usage limits stopped this: try again later.", google };
  }
  if (httpStatus === 401) return { status: "error", summary: "Google didn't accept the access token.", google };
  if (httpStatus === 403) return { status: "blocked", summary: BLOCKED_SUMMARY, google };
  if (httpStatus === 429) return { status: "error", summary: "Google says too many requests: try again in a minute.", google };
  return { status: "error", summary: `Google answered HTTP ${httpStatus}.`, google };
}

/** Google's refusal to refresh the saved connection, which every allowed check then shares. */
export function sortTokenFailure(failure: GoogleFailure): Sorted {
  const google = { httpStatus: failure.status, status: null, reason: failure.error, message: failure.description ?? "" };
  if (failure.status === null) return { status: "error", summary: "Couldn't reach Google to refresh the connection.", google };
  if (failure.error === "admin_policy_enforced") {
    return { status: "blocked", summary: "Google refused the saved connection: IITH's admins block Kernel.", google };
  }
  if (failure.error === "invalid_grant") {
    return { status: "error", summary: "Google no longer accepts the saved connection: connect again.", google };
  }
  return { status: "error", summary: "Google refused to refresh the connection.", google };
}
