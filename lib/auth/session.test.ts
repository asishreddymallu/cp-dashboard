import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createClient } from "@/lib/supabase/server";
import { getOwnerSession, requireOwner } from "./session";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((location: string) => {
    throw new Error(`NEXT_REDIRECT ${location}`);
  }),
}));

const OWNER = "3f2b8c1e-4d5a-4f6b-9c7d-8e9f0a1b2c3d";
const STRANGER = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";

function signInAs(claims: Record<string, unknown> | null) {
  const client = { auth: { getClaims: async () => ({ data: claims ? { claims } : null }) } };
  vi.mocked(createClient).mockResolvedValue(client as never);
}

describe("getOwnerSession", () => {
  beforeEach(() => {
    vi.stubEnv("OWNER_USER_ID", OWNER);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  test("returns the owner with their GitHub login", async () => {
    signInAs({ sub: OWNER, user_metadata: { user_name: "asishreddymallu" } });

    expect(await getOwnerSession()).toEqual({ userId: OWNER, githubLogin: "asishreddymallu" });
  });

  test("ignores a user_name claim that matches but belongs to someone else", async () => {
    signInAs({ sub: STRANGER, user_metadata: { user_name: "asishreddymallu" } });

    expect(await getOwnerSession()).toBeNull();
  });

  test("returns null when signed out", async () => {
    signInAs(null);

    expect(await getOwnerSession()).toBeNull();
  });

  test("returns null for everyone while OWNER_USER_ID is unset", async () => {
    vi.stubEnv("OWNER_USER_ID", "");
    signInAs({ sub: OWNER });

    expect(await getOwnerSession()).toBeNull();
  });

  test("requireOwner redirects to /login for anyone but the owner", async () => {
    signInAs({ sub: STRANGER });

    await expect(requireOwner()).rejects.toThrow("NEXT_REDIRECT /login");
  });

  test("requireOwner returns the session for the owner", async () => {
    signInAs({ sub: OWNER });

    expect(await requireOwner()).toEqual({ userId: OWNER, githubLogin: null });
  });
});
