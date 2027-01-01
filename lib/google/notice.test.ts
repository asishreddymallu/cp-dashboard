import { describe, expect, test } from "vitest";
import { noticeFromCookie, noticeText, noticeToCookie } from "./notice";

const NOW = Date.parse("2027-01-02T10:00:00+05:30");
const cookieOf = (step: "connect" | "calendar" | "classroom" | null, error: string | null, detail: string | null) =>
  noticeToCookie({ step, error, detail }, NOW);

describe("the notice's cookie, which only Kernel's callback sets (never the address, which anyone can write)", () => {
  test("round-trips a step that worked", () => {
    expect(noticeFromCookie(cookieOf("calendar", null, null), NOW + 1_000)).toEqual({ step: "calendar", error: null, detail: null });
  });

  test("round-trips Google's error and its description", () => {
    expect(noticeFromCookie(cookieOf("classroom", "invalid_grant", "Bad Request"), NOW)).toEqual({
      step: "classroom",
      error: "invalid_grant",
      detail: "Bad Request",
    });
  });

  test("an answer with no pending request has no step: it shows under Connect", () => {
    expect(noticeFromCookie(cookieOf(null, "expired", null), NOW)).toEqual({ step: "connect", error: "expired", detail: null });
  });

  test("cuts a long description", () => {
    expect(noticeFromCookie(cookieOf("connect", "save_failed", "x".repeat(500)), NOW)?.detail).toHaveLength(300);
  });

  test("never passes on an odd code", () => {
    expect(noticeFromCookie(cookieOf("connect", "<script>", null), NOW)?.error).toBe("unknown_error");
  });

  test("is nothing when missing, garbled, of an unknown step, or over a minute old", () => {
    const stale = Buffer.from(JSON.stringify({ step: "gmail", error: null, detail: null, at: NOW })).toString("base64url");

    expect(noticeFromCookie(undefined, NOW)).toBeNull();
    expect(noticeFromCookie("not-json", NOW)).toBeNull();
    expect(noticeFromCookie(stale, NOW)).toBeNull();
    expect(noticeFromCookie(cookieOf("calendar", null, null), NOW + 60_001)).toBeNull();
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
