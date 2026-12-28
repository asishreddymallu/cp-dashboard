import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from "vitest";
import { MAX_CAPTURE_BYTES, captureStatement, type CaptureDeps, type StatementRow } from "./capture";

const TOKEN = "capture-token-for-tests";
const NOW = new Date("2026-12-28T03:00:00Z");
const PAGE = {
  url: "https://codeforces.com/contest/1985/problem/F?locale=en",
  title: "F. Final Boss",
  timeLimit: "2 seconds",
  memoryLimit: "256 megabytes",
  sections: [
    { kind: "legend", html: "<p>Beat the boss with $$$h$$$ health.<script>steal()</script></p>" },
    { kind: "input", title: "Input", html: "<p>The first line holds $$$t$$$.</p>" },
  ],
  samples: [{ input: "1\n50 2\n", output: "3\n" }],
};

function capture(body: unknown, authorization: string | null = `Bearer ${TOKEN}`, deps: Partial<CaptureDeps> = {}) {
  const save = vi.fn<(row: StatementRow) => Promise<{ error: string | null }>>(async () => ({ error: null }));
  const response = captureStatement(
    { authorization, body: typeof body === "string" ? body : JSON.stringify(body) },
    { token: TOKEN, save, now: () => NOW, ...deps },
  );
  return { response, save };
}

let consoleError: MockInstance<typeof console.error>;

beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

describe("captureStatement", () => {
  test("saves the page's statement, cleaned, under its problem id", async () => {
    const { response, save } = capture(PAGE);

    await expect(response).resolves.toEqual({ status: 200, body: { ok: true, problemId: "1985F" } });
    expect(save).toHaveBeenCalledWith({
      platform: "cf",
      problem_id: "1985F",
      title: "F. Final Boss",
      time_limit_ms: 2000,
      memory_limit_mb: 256,
      sections: [
        { kind: "legend", html: "<p>Beat the boss with $$$h$$$ health.</p>" },
        { kind: "input", title: "Input", html: "<p>The first line holds $$$t$$$.</p>" },
      ],
      samples: [{ input: "1\n50 2\n", output: "3\n" }],
      source_url: "https://codeforces.com/contest/1985/problem/F",
      captured_at: "2026-12-28T03:00:00.000Z",
    });
  });

  test("leaves out sections that come out empty once cleaned", async () => {
    const { response, save } = capture({ ...PAGE, sections: [...PAGE.sections, { kind: "note", html: "<script>x</script>" }] });
    await response;

    expect(save.mock.calls[0]?.[0].sections.map(({ kind }) => kind)).toEqual(["legend", "input"]);
  });

  test.each([
    ["no token", null],
    ["the wrong token", "Bearer not-the-token"],
    ["the token without Bearer", TOKEN],
  ])("refuses a capture with %s, without reading it", async (_, authorization) => {
    const { response, save } = capture(PAGE, authorization);

    await expect(response).resolves.toEqual({ status: 401, body: { ok: false, error: "Wrong or missing capture token." } });
    expect(save).not.toHaveBeenCalled();
  });

  test("says when capture isn't set up", async () => {
    const { response } = capture(PAGE, `Bearer ${TOKEN}`, { token: null });

    await expect(response).resolves.toEqual({
      status: 503,
      body: { ok: false, error: "Statement capture isn't set up: STATEMENT_CAPTURE_TOKEN is missing." },
    });
  });

  test("turns down a page too big to be a statement", async () => {
    const { response, save } = capture("x".repeat(MAX_CAPTURE_BYTES + 1));

    await expect(response).resolves.toMatchObject({ status: 413 });
    expect(save).not.toHaveBeenCalled();
  });

  test.each([
    ["text that isn't JSON", "<html>"],
    ["a capture without a title", { ...PAGE, title: "" }],
    ["sections that aren't a list", { ...PAGE, sections: "legend" }],
    ["a section of an unknown kind", { ...PAGE, sections: [{ kind: "script", html: "<p>x</p>" }] }],
  ])("turns down %s", async (_, body) => {
    await expect(capture(body).response).resolves.toEqual({
      status: 400,
      body: { ok: false, error: "That isn't a capture the dashboard can read." },
    });
  });

  test("only saves Codeforces problem pages", async () => {
    await expect(capture({ ...PAGE, url: "https://codeforces.com/blog/entry/1" }).response).resolves.toEqual({
      status: 400,
      body: { ok: false, error: "Only Codeforces problem pages can be saved." },
    });
  });

  test("says when the statement couldn't be saved, and logs why", async () => {
    const { response } = capture(PAGE, `Bearer ${TOKEN}`, { save: async () => ({ error: "permission denied" }) });

    await expect(response).resolves.toEqual({ status: 500, body: { ok: false, error: "Couldn't save the statement." } });
    expect(consoleError).toHaveBeenCalledWith("[statements] saving 1985F failed:", "permission denied");
  });
});
