import { describe, expect, test } from "vitest";
import { noticeText, readNotice, settingsPath } from "./notice";

describe("settingsPath and readNotice", () => {
  test("round-trip a step that worked", () => {
    const path = settingsPath({ step: "calendar", error: null, detail: null });

    expect(path).toBe("/settings?google=calendar&allowed=1");
    expect(readNotice(Object.fromEntries(new URL(path, "https://k.example").searchParams))).toEqual({
      step: "calendar",
      error: null,
      detail: null,
    });
  });

  test("round-trip Google's error and its description", () => {
    const path = settingsPath({ step: "classroom", error: "invalid_grant", detail: "Bad Request" });

    expect(readNotice(Object.fromEntries(new URL(path, "https://k.example").searchParams))).toEqual({
      step: "classroom",
      error: "invalid_grant",
      detail: "Bad Request",
    });
  });

  test("an answer with no pending request has no step: it shows under Connect", () => {
    expect(settingsPath({ step: null, error: "expired", detail: null })).toBe("/settings?google=connect&error=expired");
  });

  test("cuts a long description", () => {
    const path = settingsPath({ step: "connect", error: "save_failed", detail: "x".repeat(500) });

    expect(readNotice(Object.fromEntries(new URL(path, "https://k.example").searchParams))?.detail).toHaveLength(300);
  });

  test("reads nothing from other pages' parameters, and never trusts an odd code", () => {
    expect(readNotice({})).toBeNull();
    expect(readNotice({ google: "gmail", allowed: "1" })).toBeNull();
    expect(readNotice({ google: "connect", error: "<script>" })).toEqual({ step: "connect", error: "unknown_error", detail: null });
    expect(readNotice({ google: ["connect", "calendar"], allowed: "1" })).toBeNull();
  });
});

describe("noticeText", () => {
  test.each([
    ["admin_policy_enforced", "IITH's admins block Kernel from this."],
    ["access_denied", "Google says access was denied: you pressed Cancel, or IITH refused."],
    ["other_account", "That's a different Google account from the connected one: disconnect first to switch."],
    ["not_granted", "You unticked this step's access on Google's screen: press Allow again and leave it ticked."],
    ["expired", "The request to Google is over 10 minutes old, or began in another browser: try again."],
  ])("says what %s means", (code, text) => {
    expect(noticeText(code)).toBe(text);
  });

  test("any other code from Google is a plain refusal, its code shown beside it", () => {
    expect(noticeText("org_internal")).toBe("Google refused.");
  });
});
