import { createServerClient } from "@supabase/ssr";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createClient } from "./server";

vi.mock("next/cache", () => ({ io: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ getAll: () => [], set: () => {} })),
}));
vi.mock("@supabase/ssr", () => ({ createServerClient: vi.fn(() => ({})) }));

describe("createClient", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abc.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_x");
    vi.mocked(createServerClient).mockClear();
    vi.mocked(cookies).mockClear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  // Supabase reads Date.now() when it loads the session. With Partial
  // Prefetching, cookies() can resolve during a prefetch prerender, so nothing
  // may touch cookies or Supabase until io() says this is a real request.
  test("waits for io() before reading cookies or creating the Supabase client", async () => {
    // Arrange
    let releaseIo: () => void = () => {};
    vi.mocked(io).mockReturnValue(
      new Promise<void>((resolve) => {
        releaseIo = resolve;
      }),
    );

    // Act
    const pending = createClient();
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Assert: still parked on io()
    expect(cookies).not.toHaveBeenCalled();
    expect(createServerClient).not.toHaveBeenCalled();

    releaseIo();
    await pending;
    expect(createServerClient).toHaveBeenCalledOnce();
  });
});
