import { describe, expect, test } from "vitest";
import {
  googleProblem,
  readCaptureToken,
  readCodeforcesAuth,
  readCronSecret,
  readGoogleEnv,
  readFriendHandles,
  gitHubSolutionsProblem,
  readGitHubSolutionsEnv,
  readJudge0Env,
  readLeetCodeEnv,
  readOwnerUserId,
  readRunnerEnv,
  readSupabaseEnv,
  readSyncEnv,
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

describe("readCaptureToken", () => {
  const TOKEN = "a-capture-token-long-enough-to-guess-at-never";

  test("returns the userscript's token, trimmed", () => {
    expect(readCaptureToken({ STATEMENT_CAPTURE_TOKEN: ` ${TOKEN} ` })).toBe(TOKEN);
  });

  test("returns null when it's missing or too short to be safe", () => {
    expect(readCaptureToken({})).toBeNull();
    expect(readCaptureToken({ STATEMENT_CAPTURE_TOKEN: "short" })).toBeNull();
  });
});

describe("readRunnerEnv", () => {
  test("returns the sample runner's snapshot id, trimmed", () => {
    expect(readRunnerEnv({ RUNNER_SNAPSHOT_ID: " snap_Example123 " })).toEqual({ snapshotId: "snap_Example123" });
  });

  test("returns null when the id is missing or isn't a snapshot id", () => {
    expect(readRunnerEnv({})).toBeNull();
    expect(readRunnerEnv({ RUNNER_SNAPSHOT_ID: "" })).toBeNull();
    expect(readRunnerEnv({ RUNNER_SNAPSHOT_ID: "sbx_5e6d40b6" })).toBeNull();
  });
});

function thrownMessage(run: () => unknown): string {
  try {
    run();
  } catch (error: unknown) {
    return error instanceof Error ? error.message : String(error);
  }
  return "";
}

describe("readSyncEnv", () => {
  const complete = {
    NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co",
    SUPABASE_SECRET_KEY: "sb_secret_abc123",
    OWNER_USER_ID: OWNER_ID,
  };

  test("returns what the sync needs to write to Supabase", () => {
    expect(readSyncEnv(complete)).toEqual({
      supabaseUrl: "https://abc.supabase.co",
      secretKey: "sb_secret_abc123",
      ownerUserId: OWNER_ID,
    });
  });

  test("throws naming every missing variable", () => {
    expect(() => readSyncEnv({})).toThrow(
      /NEXT_PUBLIC_SUPABASE_URL.*SUPABASE_SECRET_KEY.*OWNER_USER_ID/,
    );
  });

  test("refuses a key that isn't a secret key, without repeating the key", () => {
    const message = thrownMessage(() =>
      readSyncEnv({ ...complete, SUPABASE_SECRET_KEY: "sb_publishable_oops" }),
    );
    expect(message).toMatch(/SUPABASE_SECRET_KEY/);
    expect(message).not.toContain("sb_publishable_oops");
  });

  test("accepts an owner id pasted in uppercase or with spaces", () => {
    const env = { ...complete, OWNER_USER_ID: ` ${OWNER_ID.toUpperCase()} ` };
    expect(readSyncEnv(env).ownerUserId).toBe(OWNER_ID);
  });
});

describe("readCronSecret", () => {
  const secret = "0123456789abcdef0123456789abcdef";

  test("returns a secret of 32 characters or more, trimmed", () => {
    expect(readCronSecret({ CRON_SECRET: secret })).toBe(secret);
    expect(readCronSecret({ CRON_SECRET: ` ${secret}\n` })).toBe(secret);
  });

  test.each([
    ["unset", {}],
    ["blank", { CRON_SECRET: "   " }],
    ["31 characters", { CRON_SECRET: secret.slice(1) }],
  ])("returns null when %s, which refuses every request", (_case, env) => {
    expect(readCronSecret(env)).toBeNull();
  });
});

describe("readGitHubSolutionsEnv", () => {
  const TOKEN = "github_pat_11ABCDEFG0_abcdefghijklmnopqrstuvwxyz0123456789";

  test("returns the fine-grained token and the repo's owner and name, trimmed", () => {
    const env = { GITHUB_SOLUTIONS_TOKEN: ` ${TOKEN} `, GITHUB_SOLUTIONS_REPO: " someone/cp-solutions " };

    expect(readGitHubSolutionsEnv(env)).toEqual({ token: TOKEN, owner: "someone", repo: "cp-solutions" });
  });

  test("returns null when either is missing", () => {
    expect(readGitHubSolutionsEnv({})).toBeNull();
    expect(readGitHubSolutionsEnv({ GITHUB_SOLUTIONS_TOKEN: TOKEN })).toBeNull();
    expect(readGitHubSolutionsEnv({ GITHUB_SOLUTIONS_REPO: "someone/cp-solutions" })).toBeNull();
  });

  test("takes only a fine-grained token, never a classic one with wider reach", () => {
    const env = { GITHUB_SOLUTIONS_TOKEN: "ghp_abcdefghijklmnopqrstuvwxyz0123456789", GITHUB_SOLUTIONS_REPO: "a/b" };
    expect(readGitHubSolutionsEnv(env)).toBeNull();
  });

  test.each(["cp-solutions", "someone/", "/cp-solutions", "a/b/c", "some one/x", "a/.."])(
    "refuses %s as a repo",
    (repo) => {
      expect(readGitHubSolutionsEnv({ GITHUB_SOLUTIONS_TOKEN: TOKEN, GITHUB_SOLUTIONS_REPO: repo })).toBeNull();
    },
  );
});

describe("gitHubSolutionsProblem", () => {
  const TOKEN = "github_pat_11ABCDEFG0_abcdefghijklmnopqrstuvwxyz0123456789";

  test("is null when both are usable", () => {
    expect(gitHubSolutionsProblem({ GITHUB_SOLUTIONS_TOKEN: TOKEN, GITHUB_SOLUTIONS_REPO: "someone/cp-solutions" })).toBeNull();
  });

  test("asks for both when neither is set", () => {
    expect(gitHubSolutionsProblem({})).toBe("set GITHUB_SOLUTIONS_TOKEN and GITHUB_SOLUTIONS_REPO");
  });

  test("names what's malformed, never the value", () => {
    const classic = "ghp_abcdefghijklmnopqrstuvwxyz0123456789";
    const problem = gitHubSolutionsProblem({
      GITHUB_SOLUTIONS_TOKEN: classic,
      GITHUB_SOLUTIONS_REPO: "https://github.com/someone/cp-solutions",
    });
    expect(problem).toBe(
      "GITHUB_SOLUTIONS_TOKEN isn't a fine-grained token (github_pat_…); GITHUB_SOLUTIONS_REPO isn't owner/name, such as someone/cp-solutions",
    );
    expect(problem).not.toContain(classic);
  });

  test("names the one that's missing", () => {
    expect(gitHubSolutionsProblem({ GITHUB_SOLUTIONS_TOKEN: TOKEN })).toBe("set GITHUB_SOLUTIONS_REPO");
    expect(gitHubSolutionsProblem({ GITHUB_SOLUTIONS_REPO: "a/b" })).toBe("set GITHUB_SOLUTIONS_TOKEN");
  });
});

describe("readCodeforcesAuth", () => {
  const KEY = "0123456789abcdef0123456789abcdef01234567";
  const SECRET = "fedcba9876543210fedcba9876543210fedcba98";

  test("returns the key and secret, trimmed", () => {
    expect(readCodeforcesAuth({ CF_API_KEY: ` ${KEY} `, CF_API_SECRET: SECRET })).toEqual({ key: KEY, secret: SECRET });
  });

  test("returns null when either is missing or too short to be a key", () => {
    expect(readCodeforcesAuth({})).toBeNull();
    expect(readCodeforcesAuth({ CF_API_KEY: KEY })).toBeNull();
    expect(readCodeforcesAuth({ CF_API_KEY: KEY, CF_API_SECRET: "short" })).toBeNull();
  });
});

describe("readFriendHandles", () => {
  test("splits handles on commas and spaces, once each, leaving out what isn't a handle", () => {
    expect(readFriendHandles({ CF_FRIEND_HANDLES: " tourist, Benq  jiangly;TOURIST, a, bad handle!, x.y-z_1 " })).toEqual([
      "tourist",
      "Benq",
      "jiangly",
      "bad",
      "x.y-z_1",
    ]);
  });

  test("is empty when unset", () => {
    expect(readFriendHandles({})).toEqual([]);
  });

  test("keeps at most 100", () => {
    const many = Array.from({ length: 150 }, (_, index) => `user${index}`).join(",");
    expect(readFriendHandles({ CF_FRIEND_HANDLES: many })).toHaveLength(100);
  });
});

describe("readGoogleEnv", () => {
  // Built from parts: GitHub's secret scanning takes the whole string for a real client ID.
  const CLIENT_ID = ["123456789012", "abcdefghijklmnopqrstuvwxyz012345"].join("-") + ".apps.googleusercontent.com";
  const CLIENT_SECRET = "test-client-secret-not-a-real-one";
  /** 32 bytes, as `openssl rand -base64 32` writes them. */
  const KEY = Buffer.alloc(32, 7).toString("base64");
  const env = { GOOGLE_CLIENT_ID: ` ${CLIENT_ID} `, GOOGLE_CLIENT_SECRET: ` ${CLIENT_SECRET} `, GOOGLE_TOKEN_KEY: ` ${KEY} ` };

  test("returns the OAuth client and the 32-byte token key, trimmed", () => {
    const google = readGoogleEnv(env);

    expect(google).toMatchObject({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
    expect(google?.tokenKey.equals(Buffer.alloc(32, 7))).toBe(true);
  });

  test("returns null when any is missing or malformed", () => {
    expect(readGoogleEnv({})).toBeNull();
    expect(readGoogleEnv({ ...env, GOOGLE_CLIENT_ID: "123.example.com" })).toBeNull();
    expect(readGoogleEnv({ ...env, GOOGLE_CLIENT_SECRET: "short" })).toBeNull();
    expect(readGoogleEnv({ ...env, GOOGLE_TOKEN_KEY: Buffer.alloc(16).toString("base64") })).toBeNull();
    expect(readGoogleEnv({ ...env, GOOGLE_TOKEN_KEY: "not base64 at all, but 44 characters long!!!" })).toBeNull();
  });

  test("is off on Vercel previews, which share the production database, even if they're set there", () => {
    expect(readGoogleEnv({ ...env, VERCEL_ENV: "preview" })).toBeNull();
    expect(readGoogleEnv({ ...env, VERCEL_ENV: "production" })).not.toBeNull();
    expect(readGoogleEnv({ ...env, VERCEL_ENV: "development" })).not.toBeNull();
  });
});

describe("googleProblem", () => {
  // Built from parts: GitHub's secret scanning takes the whole string for a real client ID.
  const CLIENT_ID = ["123456789012", "abcdefghijklmnopqrstuvwxyz012345"].join("-") + ".apps.googleusercontent.com";
  const KEY = Buffer.alloc(32, 7).toString("base64");
  const env = { GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_CLIENT_SECRET: "test-client-secret-not-a-real-one", GOOGLE_TOKEN_KEY: KEY };

  test("is null when readGoogleEnv can use them", () => {
    expect(googleProblem(env)).toBeNull();
  });

  test("asks for all three when none is set", () => {
    expect(googleProblem({})).toBe("set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_TOKEN_KEY");
  });

  test("names what's missing or malformed, never the value", () => {
    const problem = googleProblem({ GOOGLE_CLIENT_ID: "my-client", GOOGLE_TOKEN_KEY: "c2hvcnQ=" });

    expect(problem).toBe(
      "GOOGLE_CLIENT_ID isn't a Google OAuth client ID (….apps.googleusercontent.com); set GOOGLE_CLIENT_SECRET; " +
        "GOOGLE_TOKEN_KEY isn't 32 bytes in base64 (make one with openssl rand -base64 32)",
    );
    expect(problem).not.toContain("my-client");
  });

  test("says Google is off on previews", () => {
    expect(googleProblem({ ...env, VERCEL_ENV: "preview" })).toBe(
      "Google is off on previews: they share the production database",
    );
  });
});
