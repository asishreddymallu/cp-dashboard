import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from "vitest";
import { dismissUpsolve, restoreUpsolve, type DismissDeps } from "./dismiss";

const NOW = new Date("2026-12-29T10:00:00.000Z");

function deps(overrides: Partial<DismissDeps> = {}) {
  const calls: string[] = [];
  return {
    calls,
    deps: {
      isOwner: async () => true,
      dismiss: async (problemId: string, at: string) => {
        calls.push(`dismiss ${problemId} ${at}`);
        return { error: null };
      },
      restore: async (problemId: string) => {
        calls.push(`restore ${problemId}`);
        return { error: null };
      },
      now: () => NOW,
      ...overrides,
    } satisfies DismissDeps,
  };
}

let consoleError: MockInstance<typeof console.error>;

beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

describe("dismissUpsolve", () => {
  test("records the dismissal at the server's time", async () => {
    const { deps: d, calls } = deps();
    await expect(dismissUpsolve({ problemId: "2227A" }, d)).resolves.toEqual({ ok: true });
    expect(calls).toEqual([`dismiss 2227A ${NOW.toISOString()}`]);
  });

  test("refuses everyone but the owner, writing nothing", async () => {
    const { deps: d, calls } = deps({ isOwner: async () => false });
    await expect(dismissUpsolve({ problemId: "2227A" }, d)).resolves.toMatchObject({ ok: false, error: expect.stringMatching(/signed out/) });
    await expect(restoreUpsolve({ problemId: "2227A" }, d)).resolves.toMatchObject({ ok: false });
    expect(calls).toEqual([]);
  });

  test.each([null, {}, { problemId: "2227a; drop" }, { problemId: 7 }])("refuses %j", async (input) => {
    const { deps: d, calls } = deps();
    await expect(dismissUpsolve(input, d)).resolves.toEqual({ ok: false, error: "That isn't a problem on the queue." });
    await expect(restoreUpsolve(input, d)).resolves.toEqual({ ok: false, error: "That isn't a problem on the queue." });
    expect(calls).toEqual([]);
  });

  test("says why a write failed, and logs it", async () => {
    const { deps: d } = deps({ dismiss: async () => ({ error: "permission denied" }) });
    await expect(dismissUpsolve({ problemId: "2227A" }, d)).resolves.toEqual({
      ok: false,
      error: "Couldn't dismiss 2227A: permission denied",
    });
    expect(consoleError).toHaveBeenCalled();
  });
});

describe("restoreUpsolve", () => {
  test("deletes the dismissal", async () => {
    const { deps: d, calls } = deps();
    await expect(restoreUpsolve({ problemId: "2227A" }, d)).resolves.toEqual({ ok: true });
    expect(calls).toEqual(["restore 2227A"]);
  });

  test("says why it couldn't put it back", async () => {
    const { deps: d } = deps({ restore: async () => ({ error: "timeout" }) });
    await expect(restoreUpsolve({ problemId: "2227A" }, d)).resolves.toEqual({
      ok: false,
      error: "Couldn't put 2227A back: timeout",
    });
  });
});
