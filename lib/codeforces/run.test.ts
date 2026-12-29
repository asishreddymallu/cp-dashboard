import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import { createCodeforcesClient } from "./api";
import { syncCodeforces } from "./run";
import { runCodeforcesSync } from "./sync";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => ({ admin: true })) }));
vi.mock("./sync", () => ({ runCodeforcesSync: vi.fn(async () => ({ status: "busy" })) }));
vi.mock("./api", () => ({ createCodeforcesClient: vi.fn(() => ({ client: true })) }));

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
});
