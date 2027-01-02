import { describe, expect, test } from "vitest";
import { decideAccess, isOwner } from "./access";

const OWNER = "3f2b8c1e-4d5a-4f6b-9c7d-8e9f0a1b2c3d";
const STRANGER = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";

describe("isOwner", () => {
  test("is true only for the configured owner id", () => {
    expect(isOwner(OWNER, OWNER)).toBe(true);
    expect(isOwner(STRANGER, OWNER)).toBe(false);
  });

  test("is false for everyone when no owner is configured", () => {
    expect(isOwner(OWNER, null)).toBe(false);
  });

  test("is false when there is no signed-in user", () => {
    expect(isOwner(null, OWNER)).toBe(false);
  });
});

describe("decideAccess when signed out", () => {
  test("redirects app pages to /login", () => {
    const decision = decideAccess({ pathname: "/today", userId: null, ownerUserId: OWNER });

    expect(decision).toEqual({ action: "redirect", location: "/login", signOut: false });
  });

  test("returns 401 for API routes instead of redirecting", () => {
    const decision = decideAccess({
      pathname: "/api/probe/judge0",
      userId: null,
      ownerUserId: OWNER,
    });

    expect(decision).toEqual({ action: "deny", status: 401, signOut: false });
  });

  test("allows the login page and the OAuth callback", () => {
    for (const pathname of ["/login", "/auth/callback"]) {
      const decision = decideAccess({ pathname, userId: null, ownerUserId: OWNER });

      expect(decision).toEqual({ action: "allow", signOut: false });
    }
  });
});

describe("decideAccess for the public privacy page", () => {
  test("lets anyone read /privacy, signed in or not, and signs nobody out for it", () => {
    for (const userId of [null, OWNER, STRANGER]) {
      expect(decideAccess({ pathname: "/privacy", userId, ownerUserId: OWNER })).toEqual({ action: "allow", signOut: false });
    }
  });

  test("opens only /privacy itself: anything under it stays private", () => {
    expect(decideAccess({ pathname: "/privacy/more", userId: null, ownerUserId: OWNER })).toEqual({
      action: "redirect",
      location: "/login",
      signOut: false,
    });
  });
});

describe("decideAccess for the Google trial's callback", () => {
  test("needs the owner's session, like every other API route", () => {
    const pathname = "/api/google/callback";

    expect(decideAccess({ pathname, userId: null, ownerUserId: OWNER })).toEqual({ action: "deny", status: 401, signOut: false });
    expect(decideAccess({ pathname, userId: OWNER, ownerUserId: OWNER })).toEqual({ action: "allow", signOut: false });
  });
});

describe("decideAccess when signed in as the owner", () => {
  test("allows app pages and API routes", () => {
    for (const pathname of ["/today", "/analytics", "/api/probe/cf-api", "/"]) {
      const decision = decideAccess({ pathname, userId: OWNER, ownerUserId: OWNER });

      expect(decision).toEqual({ action: "allow", signOut: false });
    }
  });

  test("sends /login straight to /today", () => {
    const decision = decideAccess({ pathname: "/login", userId: OWNER, ownerUserId: OWNER });

    expect(decision).toEqual({ action: "redirect", location: "/today", signOut: false });
  });
});

describe("decideAccess when signed in as someone else", () => {
  test("signs out and redirects app pages to the not-allowed message", () => {
    const decision = decideAccess({ pathname: "/today", userId: STRANGER, ownerUserId: OWNER });

    expect(decision).toEqual({
      action: "redirect",
      location: "/login?error=not_allowed",
      signOut: true,
    });
  });

  test("signs out and returns 403 for API routes", () => {
    const decision = decideAccess({
      pathname: "/api/probe/leetcode-auth",
      userId: STRANGER,
      ownerUserId: OWNER,
    });

    expect(decision).toEqual({ action: "deny", status: 403, signOut: true });
  });

  test("signs out but still shows the login page", () => {
    const decision = decideAccess({ pathname: "/login", userId: STRANGER, ownerUserId: OWNER });

    expect(decision).toEqual({ action: "allow", signOut: true });
  });

  test("leaves the OAuth callback alone so a new sign-in can finish", () => {
    const decision = decideAccess({
      pathname: "/auth/callback",
      userId: STRANGER,
      ownerUserId: OWNER,
    });

    expect(decision).toEqual({ action: "allow", signOut: false });
  });

  test("treats everyone as someone else while OWNER_USER_ID is unset", () => {
    const decision = decideAccess({ pathname: "/today", userId: OWNER, ownerUserId: null });

    expect(decision).toEqual({
      action: "redirect",
      location: "/login?error=not_allowed",
      signOut: true,
    });
  });
});

describe("decideAccess for the scheduled sync", () => {
  // pg_cron calls it with a bearer secret and no session; the route checks the secret.
  test("lets it through to check its own secret, whoever is signed in", () => {
    for (const userId of [null, STRANGER, OWNER]) {
      const decision = decideAccess({ pathname: "/api/sync/codeforces", userId, ownerUserId: OWNER });

      expect(decision).toEqual({ action: "allow", signOut: false });
    }
  });

  test("lets the Google sync through too: it checks the same bearer secret", () => {
    for (const userId of [null, STRANGER, OWNER]) {
      expect(decideAccess({ pathname: "/api/sync/google", userId, ownerUserId: OWNER })).toEqual({ action: "allow", signOut: false });
    }
  });

  test("lets the price run through too: it checks the same bearer secret", () => {
    for (const userId of [null, STRANGER, OWNER]) {
      expect(decideAccess({ pathname: "/api/sync/prices", userId, ownerUserId: OWNER })).toEqual({ action: "allow", signOut: false });
    }
  });

  test("lets the statement capture and its userscript through: one checks its token, the other holds no secrets", () => {
    for (const pathname of ["/api/statements", "/capture.user.js"]) {
      expect(decideAccess({ pathname, userId: null, ownerUserId: OWNER })).toEqual({ action: "allow", signOut: false });
    }
  });

  test("keeps every other API path behind the session", () => {
    for (const pathname of ["/api/sync/other", "/api/sync/codeforces/extra", "/api/sync/prices/extra", "/api/sync", "/api/sync/codeforces/", "/api/statements/x"]) {
      const decision = decideAccess({ pathname, userId: null, ownerUserId: OWNER });

      expect(decision).toEqual({ action: "deny", status: 401, signOut: false });
    }
  });
});

describe("decideAccess path matching", () => {
  test("does not treat look-alike paths as public or API", () => {
    const loginLike = decideAccess({ pathname: "/login-help", userId: null, ownerUserId: OWNER });
    const apiLike = decideAccess({ pathname: "/apis", userId: null, ownerUserId: OWNER });

    expect(loginLike).toEqual({ action: "redirect", location: "/login", signOut: false });
    expect(apiLike).toEqual({ action: "redirect", location: "/login", signOut: false });
  });
});
