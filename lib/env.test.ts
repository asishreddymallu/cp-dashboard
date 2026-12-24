import { describe, expect, test } from "vitest";
import {
  readJudge0Env,
  readLeetCodeEnv,
  readOwnerUserId,
  readSupabaseEnv,
} from "./env";

const OWNER_ID = "3f2b8c1e-4d5a-4f6b-9c7d-8e9f0a1b2c3d";

describe("readSupabaseEnv", () => {
  test("returns url and publishable key when both are set", () => {
    const env = {
      NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x",
    };

    expect(readSupabaseEnv(env)).toEqual({
      url: "https://abc.supabase.co",
      publishableKey: "sb_publishable_x",
    });
  });

  test("throws a message naming the missing variables", () => {
    expect(() => readSupabaseEnv({})).toThrow(
      /NEXT_PUBLIC_SUPABASE_URL.*NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY/,
    );
  });

  test("throws when the url is not a url", () => {
    const env = {
      NEXT_PUBLIC_SUPABASE_URL: "abc.supabase",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x",
    };

    expect(() => readSupabaseEnv(env)).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
  });
});

describe("readOwnerUserId", () => {
  test("returns the id when it is a uuid", () => {
    expect(readOwnerUserId({ OWNER_USER_ID: OWNER_ID })).toBe(OWNER_ID);
  });

  test("lowercases the id so it matches Supabase's lowercase sub claim", () => {
    expect(readOwnerUserId({ OWNER_USER_ID: OWNER_ID.toUpperCase() })).toBe(OWNER_ID);
  });

  test("trims surrounding whitespace", () => {
    expect(readOwnerUserId({ OWNER_USER_ID: `  ${OWNER_ID}\n` })).toBe(OWNER_ID);
  });

  test("returns null when unset, empty or not a uuid", () => {
    expect(readOwnerUserId({})).toBeNull();
    expect(readOwnerUserId({ OWNER_USER_ID: "" })).toBeNull();
    expect(readOwnerUserId({ OWNER_USER_ID: "asishreddymallu" })).toBeNull();
  });
});

describe("readLeetCodeEnv", () => {
  test("returns both cookies when set", () => {
    const env = { LEETCODE_SESSION: "sess", LEETCODE_CSRF_TOKEN: "csrf" };

    expect(readLeetCodeEnv(env)).toEqual({ session: "sess", csrfToken: "csrf" });
  });

  test("returns null when either cookie is missing", () => {
    expect(readLeetCodeEnv({ LEETCODE_SESSION: "sess" })).toBeNull();
    expect(readLeetCodeEnv({ LEETCODE_CSRF_TOKEN: "csrf" })).toBeNull();
  });
});

describe("readJudge0Env", () => {
  test("returns url without trailing slash and the key", () => {
    const env = { JUDGE0_URL: "https://ce.judge0.com/", JUDGE0_API_KEY: "k" };

    expect(readJudge0Env(env)).toEqual({ url: "https://ce.judge0.com", apiKey: "k" });
  });

  test("treats an empty key as no key", () => {
    const env = { JUDGE0_URL: "https://ce.judge0.com", JUDGE0_API_KEY: "" };

    expect(readJudge0Env(env)).toEqual({ url: "https://ce.judge0.com", apiKey: null });
  });

  test("returns null when the url is missing or invalid", () => {
    expect(readJudge0Env({})).toBeNull();
    expect(readJudge0Env({ JUDGE0_URL: "not a url" })).toBeNull();
  });
});
