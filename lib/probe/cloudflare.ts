import type { ProbeOutcome } from "./run";

export interface HttpSnapshot {
  status: number;
  headers: Headers;
  body: string;
}

export type CloudflareBlock = "challenge" | "blocked";

// Sites proxied by Cloudflare send `server: cloudflare` on every response,
// including the site's own errors, so only Cloudflare's own pages count.
const CHALLENGE_MARKERS = [
  "<title>Just a moment...</title>",
  "window._cf_chl_opt",
  "Enable JavaScript and cookies to continue",
];
const BLOCK_MARKERS = ["Attention Required! | Cloudflare", "used Cloudflare to restrict access"];
// Cloudflare's plain-text error replies are the whole body, e.g. "error code: 1020".
const ERROR_CODE = /^\s*error code: 10\d\d\s*$/;

export function detectCloudflareBlock({ headers, body }: HttpSnapshot): CloudflareBlock | null {
  if (headers.get("cf-mitigated") === "challenge") return "challenge";
  if (CHALLENGE_MARKERS.some((marker) => body.includes(marker))) return "challenge";
  if (BLOCK_MARKERS.some((marker) => body.includes(marker))) return "blocked";
  if (ERROR_CODE.test(body)) return "blocked";
  return null;
}

export function cloudflareOutcome(block: CloudflareBlock, httpStatus: number): ProbeOutcome {
  if (block === "challenge") {
    return {
      ok: false,
      verdict: "cloudflare_challenge",
      message: "Cloudflare answered with a bot challenge instead of the content.",
      httpStatus,
    };
  }
  return {
    ok: false,
    verdict: "cloudflare_blocked",
    message: `Cloudflare refused the request (HTTP ${httpStatus}).`,
    httpStatus,
  };
}
