import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { syncRouteHandler } from "./handler";
import type { SyncResult } from "./sync";

const SECRET = "test-only-cron-secret-0123456789abcdef";

const DONE: SyncResult = {
  status: "done",
  ok: true,
  resources: [
    { resource: "submissions", status: "synced", rows: 3 },
    { resource: "rating", status: "synced", rows: 29 },
    { resource: "contests", status: "skipped" },
    { resource: "problemset", status: "skipped" },
  ],
};

function request(authorization?: string): Request {
  const headers = authorization === undefined ? undefined : { authorization };
  return new Request("https://cp.example/api/sync/codeforces", { method: "POST", headers });
}

function handler(sync: () => Promise<SyncResult> = async () => DONE, secret: string | null = SECRET) {
  const syncSpy = vi.fn(sync);
  return { POST: syncRouteHandler({ readSecret: () => secret, sync: syncSpy }), sync: syncSpy };
}

let consoleError: MockInstance<typeof console.error>;

beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

describe("syncRouteHandler", () => {
  it.each([
    ["no Authorization header", undefined],
    ["a wrong secret", `Bearer ${SECRET.slice(0, -1)}x`],
    ["the secret with a character missing", `Bearer ${SECRET.slice(0, -1)}`],
    ["the secret with a character more", `Bearer ${SECRET}x`],
    ["another scheme", `Basic ${SECRET}`],
    ["the bare secret", SECRET],
  ])("answers 401, without syncing, to %s", async (_case, authorization) => {
    const { POST, sync } = handler();

    const response = await POST(request(authorization));

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Missing or wrong secret." });
    expect(sync).not.toHaveBeenCalled();
  });

  it("syncs and answers 200 with what each resource did", async () => {
    const { POST, sync } = handler();

    const response = await POST(request(`Bearer ${SECRET}`));

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual(DONE);
    expect(sync).toHaveBeenCalledOnce();
  });

  it("accepts the scheme in any case and spaces around the secret", async () => {
    const { POST } = handler();

    const response = await POST(request(`bearer   ${SECRET} `));

    expect(response.status).toBe(200);
  });

  it("answers 409 while another run holds the lease", async () => {
    const { POST } = handler(async () => ({ status: "busy" }));

    const response = await POST(request(`Bearer ${SECRET}`));

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ status: "busy", message: "Another sync is running." });
  });

  it("answers 502 when a resource failed, so the cron history shows it", async () => {
    const failed: SyncResult = {
      status: "done",
      ok: false,
      resources: [{ resource: "submissions", status: "failed", error: "Codeforces user.status: no reply within 15 s" }],
    };
    const { POST } = handler(async () => failed);

    const response = await POST(request(`Bearer ${SECRET}`));

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual(failed);
  });

  it("refuses everyone, and logs why, while CRON_SECRET is unset or too short", async () => {
    const { POST, sync } = handler(undefined, null);

    const response = await POST(request("Bearer "));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "The sync isn't configured: set CRON_SECRET." });
    expect(sync).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalledWith(
      "[sync] CRON_SECRET is unset or shorter than 32 characters, so every sync request is refused.",
    );
  });

  it("answers 500 with the reason when the run itself fails", async () => {
    const { POST } = handler(async () => {
      throw new Error("The Codeforces sync is not configured. Set: SUPABASE_SECRET_KEY. See .env.example.");
    });

    const response = await POST(request(`Bearer ${SECRET}`));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: "The Codeforces sync is not configured. Set: SUPABASE_SECRET_KEY. See .env.example.",
    });
    expect(consoleError).toHaveBeenCalledWith(
      "[sync] the Codeforces sync failed:",
      "The Codeforces sync is not configured. Set: SUPABASE_SECRET_KEY. See .env.example.",
    );
  });

  it("describes a thrown non-error too", async () => {
    const { POST } = handler(async () => {
      throw "socket hang up";
    });

    const response = await POST(request(`Bearer ${SECRET}`));

    expect(await response.json()).toEqual({ error: "socket hang up" });
  });
});
