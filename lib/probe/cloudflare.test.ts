import { describe, expect, test } from "vitest";
import { cloudflareOutcome, detectCloudflareBlock, type HttpSnapshot } from "./cloudflare";

function snapshot(status: number, headers: Record<string, string> = {}, body = ""): HttpSnapshot {
  return { status, headers: new Headers(headers), body };
}

describe("detectCloudflareBlock", () => {
  test("flags the cf-mitigated challenge header", () => {
    expect(detectCloudflareBlock(snapshot(403, { "cf-mitigated": "challenge" }))).toBe("challenge");
  });

  test("flags the 'Just a moment' interstitial page", () => {
    const page = "<html><head><title>Just a moment...</title></head></html>";

    expect(detectCloudflareBlock(snapshot(503, { server: "cloudflare" }, page))).toBe("challenge");
  });

  test("flags Cloudflare's Attention Required block page", () => {
    const page = "<title>Attention Required! | Cloudflare</title>";

    expect(detectCloudflareBlock(snapshot(403, {}, page))).toBe("blocked");
  });

  test("flags Cloudflare's plain-text error codes as blocked", () => {
    const reply = snapshot(403, { server: "cloudflare" }, "error code: 1020");

    expect(detectCloudflareBlock(reply)).toBe("blocked");
  });

  test("does not match an error-code phrase inside a JSON body", () => {
    const body = JSON.stringify({ status: "FAILED", comment: "see error code: 1020 in logs" });

    expect(detectCloudflareBlock(snapshot(400, { server: "cloudflare" }, body))).toBeNull();
  });

  test("does not blame Cloudflare for the site's own 403 passed through it", () => {
    const reply = snapshot(403, { server: "cloudflare" }, "CSRF verification failed.");

    expect(detectCloudflareBlock(reply)).toBeNull();
  });

  test("ignores normal pages that only load Cloudflare's scripts", () => {
    const page = '<script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script>';

    expect(detectCloudflareBlock(snapshot(200, { server: "cloudflare" }, page))).toBeNull();
  });

  test("ignores errors that did not come from Cloudflare", () => {
    expect(detectCloudflareBlock(snapshot(403, { server: "nginx" }))).toBeNull();
  });
});

describe("cloudflareOutcome", () => {
  test("describes a challenge", () => {
    expect(cloudflareOutcome("challenge", 403)).toMatchObject({
      ok: false,
      verdict: "cloudflare_challenge",
      httpStatus: 403,
    });
  });

  test("describes a block", () => {
    expect(cloudflareOutcome("blocked", 403)).toMatchObject({
      ok: false,
      verdict: "cloudflare_blocked",
      httpStatus: 403,
    });
  });
});
