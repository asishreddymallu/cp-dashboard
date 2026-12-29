import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from "vitest";
import { jsonResponse } from "@/test/fake-fetch";
import { refused, sent, supabaseWith } from "@/test/supabase-fake";
import { createApiSlot } from "./api-slot";

const SLOT = "2026-12-29T14:00:02.000Z";
const rpc = (reply: () => Response) => (url: string, init?: RequestInit) =>
  (init?.method ?? "GET") === "POST" && new URL(url).pathname === "/rest/v1/rpc/cp_take_api_slot" ? reply() : undefined;

let consoleError: MockInstance<typeof console.error>;

beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

describe("createApiSlot", () => {
  test("takes the next shared moment, 2 s after the last request anywhere", async () => {
    const { supabase, fake } = supabaseWith(rpc(() => jsonResponse(SLOT)));

    await expect(createApiSlot(supabase)()).resolves.toBe(Date.parse(SLOT));
    expect(sent(fake, 0).body).toEqual({ p_platform: "cf", p_gap_ms: 2000 });
  });

  test("goes at once, and says so, when the slot can't be taken", async () => {
    const { supabase } = supabaseWith(rpc(refused("permission denied for function cp_take_api_slot")));
    await expect(createApiSlot(supabase, () => 42)()).resolves.toBe(42);
    expect(consoleError).toHaveBeenCalledWith(expect.stringMatching(/goes at once/), expect.stringMatching(/permission denied/));
  });

  test("goes at once when the reply isn't a time", async () => {
    const { supabase } = supabaseWith(rpc(() => jsonResponse(null)));
    await expect(createApiSlot(supabase, () => 7)()).resolves.toBe(7);
  });
});
