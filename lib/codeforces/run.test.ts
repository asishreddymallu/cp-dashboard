import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { finalizeOneRound } from "@/lib/contests/standings";
import { commitPendingSolutions } from "@/lib/solutions/save";
import { createAdminClient } from "@/lib/supabase/admin";
import { createCodeforcesClient } from "./api";
import { syncCodeforces } from "./run";
import { runCodeforcesSync } from "./sync";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => ({ admin: true })) }));
vi.mock("./sync", () => ({ runCodeforcesSync: vi.fn(async () => ({ status: "busy" })) }));
vi.mock("./api", () => ({ createCodeforcesClient: vi.fn(() => ({ client: true })) }));
vi.mock("@/lib/solutions/save", () => ({ commitPendingSolutions: vi.fn(async () => 0) }));
vi.mock("@/lib/contests/standings", () => ({ finalizeOneRound: vi.fn(async () => undefined) }));
vi.mock("@/lib/contests/store", () => ({
  createSupabaseContestStore: vi.fn(() => ({ readHandle: vi.fn(async () => handle), readPreviousHandles: vi.fn(async () => ["Old_Handle"]) })),
}));

let handle: string | null = "Asish_Uchiha";

const OWNER = "6f1c2a9e-4b7d-4c3e-9a1f-0d2e3c4b5a61";

describe("syncCodeforces", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abc.supabase.co");
    vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_test");
    vi.stubEnv("OWNER_USER_ID", OWNER.toUpperCase());
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
    handle = "Asish_Uchiha";
  });

  it("runs the sync with the secret-key client and the owner from the environment", async () => {
    await expect(syncCodeforces()).resolves.toEqual({ status: "busy" });

    expect(createAdminClient).toHaveBeenCalledWith({
      supabaseUrl: "https://abc.supabase.co",
      secretKey: "sb_secret_test",
    });
    const options = vi.mocked(runCodeforcesSync).mock.calls[0]![0];
    expect(options.ownerUserId).toBe(OWNER);

    options.makeClient(1_234);
    // Its requests take the 2 s slot the verdict watch and the standings fetch share.
    expect(createCodeforcesClient).toHaveBeenCalledWith({ deadline: 1_234, reserve: expect.any(Function) });
  });

  it("refuses to run, naming what's missing, when it isn't configured", async () => {
    vi.stubEnv("SUPABASE_SECRET_KEY", "");

    await expect(syncCodeforces()).rejects.toThrow(
      "The Codeforces sync is not configured. Set: SUPABASE_SECRET_KEY.",
    );
    expect(runCodeforcesSync).not.toHaveBeenCalled();
  });

  it("after a sync, reads a finished round's final standings with your handle and friends", async () => {
    vi.mocked(runCodeforcesSync).mockResolvedValueOnce({ status: "done", ok: true, resources: [] });
    vi.stubEnv("CF_FRIEND_HANDLES", "tourist, Benq");

    await syncCodeforces();

    expect(commitPendingSolutions).toHaveBeenCalledTimes(1);
    const deps = vi.mocked(finalizeOneRound).mock.calls[0]![0];
    expect(deps.handle).toBe("Asish_Uchiha");
    expect(deps.previousHandles).toEqual(["Old_Handle"]);
    expect(deps.friends).toEqual({ keyed: false, envHandles: ["tourist", "Benq"] });
    expect(createCodeforcesClient).toHaveBeenLastCalledWith({
      deadline: expect.any(Number),
      reserve: expect.any(Function),
      auth: undefined,
    });
  });

  it("leaves the final standings when the solutions took the run's time", async () => {
    vi.mocked(runCodeforcesSync).mockResolvedValueOnce({ status: "done", ok: true, resources: [] });
    vi.mocked(commitPendingSolutions).mockImplementationOnce(async () => {
      vi.useFakeTimers({ now: Date.now() + 40_000, toFake: ["Date"] });
      return 0;
    });

    await syncCodeforces();

    expect(finalizeOneRound).not.toHaveBeenCalled();
  });

  it("leaves the final standings without a Codeforces account, and after a sync that didn't run", async () => {
    handle = null;
    vi.mocked(runCodeforcesSync).mockResolvedValueOnce({ status: "done", ok: true, resources: [] });
    await syncCodeforces();
    await syncCodeforces();

    expect(finalizeOneRound).not.toHaveBeenCalled();
  });
});
