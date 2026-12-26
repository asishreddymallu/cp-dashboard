import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from "vitest";
import type { SyncResult } from "@/lib/codeforces/sync";
import { catchRequestFailure, describeSyncResult, runSyncNow, SYNC_NOW_IDLE } from "./sync-now";

const AT = 1_766_000_000_000;

const ALL_SYNCED: SyncResult = {
  status: "done",
  ok: true,
  resources: [
    { resource: "submissions", status: "synced", rows: 3 },
    { resource: "rating", status: "synced", rows: 29 },
    { resource: "contests", status: "skipped" },
    { resource: "problemset", status: "skipped" },
  ],
};

function failing(...resources: Array<"submissions" | "rating" | "contests" | "problemset">): SyncResult {
  return {
    status: "done",
    ok: false,
    resources: resources.map((resource) => ({ resource, status: "failed", error: "down" })),
  };
}

describe("describeSyncResult", () => {
  test("confirms a clean run", () => {
    expect(describeSyncResult(ALL_SYNCED, AT)).toEqual({ tone: "ok", message: "Synced", at: AT });
  });

  test.each([
    [["contests"], "Contest list didn't sync"],
    [["contests", "problemset"], "Contest list and problemset didn't sync"],
    [["submissions", "rating", "problemset"], "Submissions, rating history and problemset didn't sync"],
  ] as const)("names what failed: %j", (resources, message) => {
    expect(describeSyncResult(failing(...resources), AT)).toEqual({ tone: "bad", message, at: AT });
  });

  test("asks for patience while another run holds the lease", () => {
    expect(describeSyncResult({ status: "busy" }, AT)).toEqual({
      tone: "muted",
      message: "A sync is already running. Try again in a minute.",
      at: AT,
    });
  });

  test("starts idle, with nothing to say", () => {
    expect(SYNC_NOW_IDLE).toEqual({ tone: "idle", message: "", at: 0 });
  });
});

describe("runSyncNow", () => {
  let consoleError: MockInstance<typeof console.error>;

  beforeEach(() => {
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  function deps(sync: () => Promise<SyncResult>, owner = true) {
    return {
      isOwner: vi.fn(async () => owner),
      sync: vi.fn(sync),
      refresh: vi.fn(),
      now: () => AT,
    };
  }

  test("syncs, then refreshes the page's figures", async () => {
    const run = deps(async () => ALL_SYNCED);

    await expect(runSyncNow(run)).resolves.toEqual({ tone: "ok", message: "Synced", at: AT });
    expect(run.refresh).toHaveBeenCalledOnce();
  });

  test("refreshes after a partial failure too, so the reasons show", async () => {
    const run = deps(async () => failing("contests"));

    await expect(runSyncNow(run)).resolves.toMatchObject({ tone: "bad" });
    expect(run.refresh).toHaveBeenCalledOnce();
  });

  test("leaves the page alone while another run holds the lease", async () => {
    const run = deps(async () => ({ status: "busy" }));

    await expect(runSyncNow(run)).resolves.toMatchObject({ tone: "muted" });
    expect(run.refresh).not.toHaveBeenCalled();
  });

  test("refuses anyone but the owner, without syncing", async () => {
    const run = deps(async () => ALL_SYNCED, false);

    await expect(runSyncNow(run)).resolves.toEqual({
      tone: "bad",
      message: "Sign in as the owner to sync.",
      at: AT,
    });
    expect(run.sync).not.toHaveBeenCalled();
  });

  test("says why, and logs it, when the sync can't run", async () => {
    const reason = "The Codeforces sync is not configured. Set: SUPABASE_SECRET_KEY. See .env.example.";
    const run = deps(async () => {
      throw new Error(reason);
    });

    await expect(runSyncNow(run)).resolves.toEqual({
      tone: "bad",
      message: `The sync couldn't run: ${reason}`,
      at: AT,
    });
    expect(run.refresh).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalledWith("[sync-now] the Codeforces sync failed:", reason);
  });
});

describe("catchRequestFailure", () => {
  let consoleError: MockInstance<typeof console.error>;

  beforeEach(() => {
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  test("passes the action's answer through", async () => {
    const send = catchRequestFailure(async () => ({ tone: "ok", message: "Synced", at: 5 }), () => AT);

    await expect(send()).resolves.toEqual({ tone: "ok", message: "Synced", at: 5 });
    expect(consoleError).not.toHaveBeenCalled();
  });

  test("turns a request that never came back into a message, since the sync may still have run", async () => {
    // A dropped connection, a 504, or a redeploy that no longer knows the action.
    const lost = new TypeError("Failed to fetch");
    const send = catchRequestFailure(async () => {
      throw lost;
    }, () => AT);

    await expect(send()).resolves.toEqual({
      tone: "bad",
      message: "The server didn't reply. Reload the page to see whether it synced.",
      at: AT,
    });
    expect(consoleError).toHaveBeenCalledWith("[sync-now] the request failed:", lost);
  });
});
