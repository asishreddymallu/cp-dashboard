import { describe, expect, test } from "vitest";
import { MAX_REASON_LENGTH, supabaseReason, writeFailure } from "./reason";

describe("writeFailure", () => {
  test("is null when the write went through", () => {
    expect(writeFailure({ error: null, status: 201 })).toBeNull();
  });

  test("keeps PostgREST's reason", () => {
    expect(writeFailure({ error: { message: "permission denied for table cp_drafts" }, status: 403 })).toBe(
      "permission denied for table cp_drafts",
    );
  });

  test("still fails a write whose error came with no message", () => {
    expect(writeFailure({ error: { message: "" }, status: 503 })).toBe("HTTP 503 with no reason given");
    expect(writeFailure({ error: {}, status: 500 })).toBe("HTTP 500 with no reason given");
  });
});

describe("supabaseReason", () => {
  test("keeps PostgREST's own message", () => {
    expect(supabaseReason({ message: "permission denied for table cp_accounts" }, 403)).toBe(
      "permission denied for table cp_accounts",
    );
  });

  test("names the status instead of a gateway's HTML error page", () => {
    const page = `<!DOCTYPE html>\n<html><head><title>502 Bad Gateway</title></head><body>${"x".repeat(5_000)}</body></html>`;

    expect(supabaseReason({ message: page }, 502)).toBe("HTTP 502, not a Supabase reply");
  });

  test("names the status when the reply had no body", () => {
    expect(supabaseReason({ message: "" }, 500)).toBe("HTTP 500 with no reason given");
    expect(supabaseReason({ message: "  \n " }, 503)).toBe("HTTP 503 with no reason given");
  });

  test("puts a long message on one line and cuts it short", () => {
    const reason = supabaseReason({ message: `first line\n  ${"y".repeat(400)}` }, 400);

    expect(reason).toHaveLength(MAX_REASON_LENGTH);
    expect(reason).toMatch(/^first line y+…$/);
  });
});
