import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { createAdminClient } from "./admin";

vi.mock("@supabase/supabase-js", () => ({ createClient: vi.fn(() => ({})) }));

describe("createAdminClient", () => {
  it("imports server-only before anything else", () => {
    const source = readFileSync(new URL("./admin.ts", import.meta.url), "utf8");
    const statements = source
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "" && !line.startsWith("//"));

    expect(statements[0]).toBe('import "server-only";');
  });

  it("relies on server-only, which throws when bundled for the browser", () => {
    // Vitest swaps server-only for an empty stub (vitest.config.mts), so load
    // the real package. It throws on import under every condition except
    // react-server, which only Server Components get: a client import fails.
    const nodeRequire = createRequire(import.meta.url);

    expect(() => nodeRequire("server-only")).toThrow(
      "cannot be imported from a Client Component module",
    );
  });

  it("makes a client with the secret key that keeps no session", () => {
    createAdminClient({ supabaseUrl: "https://abc.supabase.co", secretKey: "sb_secret_test" });

    expect(createClient).toHaveBeenCalledWith("https://abc.supabase.co", "sb_secret_test", {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  });
});
