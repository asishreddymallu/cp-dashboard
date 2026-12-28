import { describe, expect, test } from "vitest";
import { checkJsonPost } from "./json-post";

const URL = "https://cp-dashboard-mu.vercel.app/api/run";

function post(headers: Record<string, string>): Request {
  return new Request(URL, { method: "POST", headers, body: "{}" });
}

describe("checkJsonPost", () => {
  test("takes JSON from the dashboard's own pages", () => {
    expect(checkJsonPost(post({ "content-type": "application/json", origin: "https://cp-dashboard-mu.vercel.app" }))).toBeNull();
    expect(checkJsonPost(post({ "content-type": "application/json; charset=utf-8" }))).toBeNull();
  });

  test.each(["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", ""])(
    "turns away a %j body, which a cross-site form could send",
    (type) => {
      expect(checkJsonPost(post(type ? { "content-type": type } : {}))).toEqual({ status: 415, error: "Send JSON." });
    },
  );

  test("turns away JSON sent from another site", () => {
    expect(checkJsonPost(post({ "content-type": "application/json", origin: "https://evil.example" }))).toEqual({
      status: 403,
      error: "Requests come from the dashboard's own pages only.",
    });
  });
});
