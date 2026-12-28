import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from "vitest";
import { saveDraft, saveTemplate, type SaveDeps } from "./drafts";

const NOW = new Date("2026-12-28T05:00:00Z");

function deps(overrides: Partial<SaveDeps> = {}) {
  const upsert = vi.fn<SaveDeps["upsert"]>(async () => ({ error: null }));
  return { upsert, deps: { isOwner: async () => true, upsert, now: () => NOW, ...overrides } };
}

let consoleError: MockInstance<typeof console.error>;

beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

describe("saveDraft", () => {
  test("saves the code for the problem and language, stamped now", async () => {
    const { upsert, deps: d } = deps();

    await expect(saveDraft({ problemId: "1985F", language: "cpp", code: "int main() {}" }, d)).resolves.toEqual({
      ok: true,
      savedAt: "2026-12-28T05:00:00.000Z",
    });
    expect(upsert).toHaveBeenCalledWith(
      "cp_drafts",
      { platform: "cf", problem_id: "1985F", language: "cpp", code: "int main() {}", updated_at: "2026-12-28T05:00:00.000Z" },
      "platform,problem_id,language",
    );
  });

  test("stamps the draft with the browser's own time for the code, the clock its copy uses", async () => {
    const { upsert, deps: d } = deps();
    const editedAt = NOW.getTime() - 90_000;

    await expect(saveDraft({ problemId: "1985F", language: "cpp", code: "x", editedAt }, d)).resolves.toEqual({
      ok: true,
      savedAt: "2026-12-28T04:58:30.000Z",
    });
    expect(upsert).toHaveBeenCalledWith(
      "cp_drafts",
      expect.objectContaining({ updated_at: "2026-12-28T04:58:30.000Z" }),
      "platform,problem_id,language",
    );
  });

  test("uses the server's time when the browser's clock is more than a day off", async () => {
    const { deps: d } = deps();
    const editedAt = NOW.getTime() + 2 * 24 * 60 * 60 * 1000;

    await expect(saveDraft({ problemId: "1985F", language: "cpp", code: "x", editedAt }, d)).resolves.toEqual({
      ok: true,
      savedAt: "2026-12-28T05:00:00.000Z",
    });
  });

  test("saves an empty draft too: clearing the editor is a change", async () => {
    const { deps: d } = deps();

    await expect(saveDraft({ problemId: "4A1", language: "python", code: "" }, d)).resolves.toMatchObject({ ok: true });
  });

  test("saves nothing for anyone but the owner", async () => {
    const { upsert, deps: d } = deps({ isOwner: async () => false });

    await expect(saveDraft({ problemId: "1985F", language: "cpp", code: "x" }, d)).resolves.toEqual({
      ok: false,
      error: "You're signed out. Sign in again to save.",
    });
    expect(upsert).not.toHaveBeenCalled();
  });

  test.each([
    ["a problem id that isn't one", { problemId: "../etc", language: "cpp", code: "x" }],
    ["an unknown language", { problemId: "1985F", language: "java", code: "x" }],
    ["code over 64 KB", { problemId: "1985F", language: "cpp", code: "x".repeat(65_537) }],
    ["no draft at all", null],
  ])("turns down %s", async (_, input) => {
    const { upsert, deps: d } = deps();

    await expect(saveDraft(input, d)).resolves.toEqual({ ok: false, error: "That draft can't be saved." });
    expect(upsert).not.toHaveBeenCalled();
  });

  test("says when the database refused, and logs why", async () => {
    const { deps: d } = deps({ upsert: async () => ({ error: "permission denied" }) });

    await expect(saveDraft({ problemId: "1985F", language: "cpp", code: "x" }, d)).resolves.toEqual({
      ok: false,
      error: "Couldn't save the draft.",
    });
    expect(consoleError).toHaveBeenCalledWith("[drafts] saving cp_drafts failed:", "permission denied");
  });
});

describe("saveTemplate", () => {
  test("saves the code new drafts in that language start from", async () => {
    const { upsert, deps: d } = deps();

    await expect(saveTemplate({ language: "cpp", code: "#include <bits/stdc++.h>" }, d)).resolves.toEqual({
      ok: true,
      savedAt: "2026-12-28T05:00:00.000Z",
    });
    expect(upsert).toHaveBeenCalledWith(
      "cp_templates",
      { language: "cpp", code: "#include <bits/stdc++.h>", updated_at: "2026-12-28T05:00:00.000Z" },
      "language",
    );
  });

  test("turns down an unknown language, and anyone but the owner", async () => {
    await expect(saveTemplate({ language: "rust", code: "" }, deps().deps)).resolves.toEqual({
      ok: false,
      error: "That template can't be saved.",
    });
    await expect(saveTemplate({ language: "cpp", code: "" }, deps({ isOwner: async () => false }).deps)).resolves.toEqual({
      ok: false,
      error: "You're signed out. Sign in again to save.",
    });
  });
});
