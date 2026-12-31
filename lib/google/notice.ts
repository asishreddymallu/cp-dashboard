import { isGoogleStep, type GoogleStep } from "./steps";

/*
 * What the Google callback tells the settings page, in its address:
 * /settings?google=<step>&allowed=1, or &error=<code>[&detail=…]. The code
 * is Google's own (access_denied, invalid_grant, …) or Kernel's (expired,
 * other_account, …); it's only ever shown, and only in a safe shape.
 */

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

/** Where the callback sends you: the settings page, saying how the step went. */
export function settingsPath({ step, error, detail }: { step: GoogleStep | null; error: string | null; detail: string | null }): string {
  const params = new URLSearchParams({ google: step ?? "connect" });
  if (error === null) {
    params.set("allowed", "1");
  } else {
    params.set("error", safeCode(error));
    if (detail) params.set("detail", detail.slice(0, MAX_DETAIL));
  }
  return `/settings?${params.toString()}`;
}

type SearchParams = Readonly<Record<string, string | string[] | undefined>>;

/** The settings page's notice, from its address; null when the address has none. */
export function readNotice(params: SearchParams): StepNotice | null {
  const one = (name: string) => {
    const value = params[name];
    return typeof value === "string" ? value : null;
  };
  const step = one("google");
  if (!isGoogleStep(step)) return null;
  const error = one("error");
  if (error !== null) return { step, error: safeCode(error), detail: one("detail")?.slice(0, MAX_DETAIL) || null };
  return one("allowed") === "1" ? { step, error: null, detail: null } : null;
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
