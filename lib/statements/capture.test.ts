import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from "vitest";
import {
  MAX_STORED_BYTES,
  captureStatement,
  jsonbTextBytes,
  readCapped,
  type CaptureDeps,
  type StatementRow,
} from "./capture";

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

/** A capture of `body`: a string as sent, null for a body past the size cap, anything else as JSON. */
function capture(body: unknown, authorization: string | null = `Bearer ${TOKEN}`, deps: Partial<CaptureDeps> = {}) {
  const save = vi.fn<(row: StatementRow) => Promise<{ error: string | null }>>(async () => ({ error: null }));
  const readBody = vi.fn(async () => (typeof body === "string" || body === null ? body : JSON.stringify(body)));
  const response = captureStatement({ authorization, readBody }, { token: TOKEN, save, now: () => NOW, ...deps });
  return { response, save, readBody };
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
    const { response, save, readBody } = capture(PAGE, authorization);

    await expect(response).resolves.toEqual({ status: 401, body: { ok: false, error: "Wrong or missing capture token." } });
    expect(readBody).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  test("says when capture isn't set up, without reading anything", async () => {
    const { response, readBody } = capture(PAGE, `Bearer ${TOKEN}`, { token: null });

    await expect(response).resolves.toEqual({
      status: 503,
      body: { ok: false, error: "Statement capture isn't set up: STATEMENT_CAPTURE_TOKEN is missing." },
    });
    expect(readBody).not.toHaveBeenCalled();
  });

  test("turns down a page too big to be a statement", async () => {
    const { response, save } = capture(null);

    await expect(response).resolves.toEqual({ status: 413, body: { ok: false, error: "That page is too big to be a statement." } });
    expect(save).not.toHaveBeenCalled();
  });

  test("turns down a statement bigger than the table keeps, rather than failing to save it", async () => {
    const huge = { ...PAGE, samples: [{ input: "1 ".repeat(270_000), output: "3\n" }] };
    const { response, save } = capture(huge);

    await expect(response).resolves.toEqual({ status: 413, body: { ok: false, error: "That statement is too big to keep." } });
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

describe("readCapped", () => {
  const post = (body: BodyInit | null, headers: Record<string, string> = {}) =>
    new Request("https://cp-dashboard-mu.vercel.app/api/statements", {
      method: "POST",
      body,
      headers,
      duplex: "half",
    } as RequestInit);

  /** A body sent in pieces with no Content-Length, as a chunked upload is. */
  function chunked(...pieces: string[]): ReadableStream<Uint8Array> {
    return new ReadableStream({
      start(controller) {
        for (const piece of pieces) controller.enqueue(new TextEncoder().encode(piece));
        controller.close();
      },
    });
  }

  test("reads a body within the cap", async () => {
    await expect(readCapped(post('{"a":"é"}'), 100)).resolves.toBe('{"a":"é"}');
    await expect(readCapped(post(null), 100)).resolves.toBe("");
  });

  test("turns away a body whose Content-Length is over the cap, without reading it", async () => {
    const request = post("x", { "content-length": "101" });

    await expect(readCapped(request, 100)).resolves.toBeNull();
    expect(request.bodyUsed).toBe(false);
  });

  test("stops reading a chunked body once it passes the cap", async () => {
    await expect(readCapped(post(chunked("x".repeat(60), "x".repeat(60))), 100)).resolves.toBeNull();
    await expect(readCapped(post(chunked("ab", "cd")), 100)).resolves.toBe("abcd");
  });
});

describe("jsonbTextBytes", () => {
  test("counts JSON as Postgres prints jsonb: a space after each colon and comma", () => {
    expect(jsonbTextBytes([{ kind: "legend", html: "<p>é</p>" }, { kind: "note", html: "x" }])).toBe(
      new TextEncoder().encode('[{"kind": "legend", "html": "<p>é</p>"}, {"kind": "note", "html": "x"}]').length,
    );
    expect(jsonbTextBytes([])).toBe(2);
  });

  test("leaves out keys JSON leaves out", () => {
    expect(jsonbTextBytes({ kind: "legend", title: undefined })).toBe('{"kind": "legend"}'.length);
  });

  test("puts the table's limit just past a statement of 512 KB", () => {
    expect(MAX_STORED_BYTES).toBe(512 * 1024);
  });
});
