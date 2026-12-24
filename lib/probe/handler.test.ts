import { beforeEach, describe, expect, test, vi } from "vitest";
import { getOwnerSession } from "@/lib/auth/session";
import { probeHandler } from "./handler";

vi.mock("@/lib/auth/session", () => ({ getOwnerSession: vi.fn() }));

const OWNER = { userId: "3f2b8c1e-4d5a-4f6b-9c7d-8e9f0a1b2c3d", githubLogin: "asishreddymallu" };

describe("probeHandler", () => {
  beforeEach(() => {
    vi.mocked(getOwnerSession).mockReset();
  });

  test("returns 401 without running the check when the owner isn't signed in", async () => {
    // Arrange
    vi.mocked(getOwnerSession).mockResolvedValue(null);
    const check = vi.fn();

    // Act
    const response = await probeHandler("judge0", check)();

    // Assert
    expect(response.status).toBe(401);
    expect(check).not.toHaveBeenCalled();
  });

  test("returns 200 with the probe result when the check passes", async () => {
    vi.mocked(getOwnerSession).mockResolvedValue(OWNER);
    const check = async () => ({ ok: true, verdict: "ok", message: "fine", httpStatus: 200 });

    const response = await probeHandler("cf-api", check)();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({ probe: "cf-api", ok: true, verdict: "ok" });
  });

  test("returns 503 so uptime monitors notice a failing check", async () => {
    vi.mocked(getOwnerSession).mockResolvedValue(OWNER);
    const check = async () => ({ ok: false, verdict: "timeout", message: "", httpStatus: null });

    const response = await probeHandler("cf-problem", check)();

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ probe: "cf-problem", verdict: "timeout" });
  });
});
