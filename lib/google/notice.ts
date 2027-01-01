import { z } from "zod";
import { GOOGLE_STEPS, type GoogleStep } from "./steps";

/*
 * What the Google callback tells the settings page, in a short-lived
 * httpOnly cookie that only the callback sets: never in the address, where
 * anyone could write a link that puts their own words on the page (and
 * where emails would end up in history and logs). The code is Google's own
 * (access_denied, invalid_grant, …) or Kernel's (expired, other_account, …);
 * it's only ever shown, and only in a safe shape.
 */

/** The cookie that carries how the last step went to the settings page. */
export const NOTICE_COOKIE = "kernel_google_notice";
/** Long enough to reach the page after the callback; a reload a minute later shows no stale notice. */
export const NOTICE_MAX_AGE_MS = 60_000;

export interface StepNotice {
  step: GoogleStep;
  /** Null when the step was allowed. */
  error: string | null;
  /** Google's description, or what Kernel knows more. */
  detail: string | null;
}

const CODE = /^[a-z0-9_]{1,64}$/;
const MAX_DETAIL = 300;

/** A code as it can be shown: Google's codes are snake_case; anything else isn't passed on. */
export function safeCode(code: string): string {
  return CODE.test(code) ? code : "unknown_error";
}

/** How a step went, as the callback stores it for the page; an answer with no step shows under Connect. */
export function noticeToCookie(
  { step, error, detail }: { step: GoogleStep | null; error: string | null; detail: string | null },
  now: number,
): string {
  const notice = {
    step: step ?? "connect",
    error: error === null ? null : safeCode(error),
    detail: error === null || !detail ? null : detail.slice(0, MAX_DETAIL),
    at: now,
  };
  return Buffer.from(JSON.stringify(notice)).toString("base64url");
}

const cookieSchema = z.object({
  step: z.enum(GOOGLE_STEPS),
  error: z.string().nullable(),
  detail: z.string().nullable(),
  at: z.number(),
});

/** The settings page's notice, from the callback's cookie; null when there's none, or it's garbled or stale. */
export function noticeFromCookie(value: string | undefined, now: number): StepNotice | null {
  if (!value) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  const notice = cookieSchema.safeParse(parsed);
  if (!notice.success) return null;
  const { step, error, detail, at } = notice.data;
  if (now - at > NOTICE_MAX_AGE_MS || at - now > NOTICE_MAX_AGE_MS) return null;
  return { step, error: error === null ? null : safeCode(error), detail: detail?.slice(0, MAX_DETAIL) || null };
}

const TEXTS: Readonly<Record<string, string>> = {
  admin_policy_enforced: "IITH's admins block Kernel from this.",
  access_denied: "Google says access was denied: you pressed Cancel, or IITH refused.",
  other_account: "That's a different Google account from the connected one: disconnect first to switch.",
  not_granted: "You unticked this step's access on Google's screen: press Allow again and leave it ticked.",
  expired: "The request to Google is over 10 minutes old, or began in another browser: try again.",
  state_mismatch: "Google's answer didn't match the request Kernel made: try again.",
  not_registered: "Google only answers kernel-asish.vercel.app, cp-dashboard-mu.vercel.app and localhost:3000.",
  not_set_up: "Google isn't set up here.",
  not_owner: "Sign in as the owner first.",
  no_code: "Google sent no code: try again.",
  no_account: "Google's answer didn't say which account it was: try again.",
  no_refresh_token: "Google sent no refresh token: disconnect, then connect again.",
  save_failed: "Kernel couldn't save the connection.",
  invalid_grant: "Google refused the code: try again.",
  network_error: "Couldn't reach Google.",
  timeout: "Google didn't answer in time.",
  unexpected_response: "Google's answer wasn't what Kernel expected.",
  unknown_error: "Google sent an error Kernel won't show as it is.",
};

/** What a notice's code means, in Kernel's words; the code itself is shown beside it. */
export function noticeText(code: string): string {
  return TEXTS[code] ?? "Google refused.";
}
