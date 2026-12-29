import { describe, expect, it } from "vitest";
import { fakeFetch, jsonResponse, requestHeaders, textResponse } from "@/test/fake-fetch";
import { createSolutionsRepo, GitHubApiError } from "./solutions-repo";

const TOKEN = "github_pat_11AAAAAAA0_fake_token_for_tests_only";
const SHA = "0123456789abcdef0123456789abcdef01234567";
const FILE_SHA = "fedcba9876543210fedcba9876543210fedcba98";
const CONTENTS = "https://api.github.com/repos/someone/cp-solutions/contents/codeforces/2227/A.cpp";

function repo(fetchFn: ReturnType<typeof fakeFetch>) {
  return createSolutionsRepo({ token: TOKEN, owner: "someone", repo: "cp-solutions", fetch: fetchFn });
}

const base64 = (text: string) => Buffer.from(text, "utf8").toString("base64");

describe("readFile", () => {
  it("reads a file's text and blob sha, with the token and API version", async () => {
    // GitHub wraps base64 at 60 characters.
    const content = `${base64("// 2227A · Lücky\n".repeat(5)).replace(/(.{60})/g, "$1\n")}`;
    const fetchFn = fakeFetch(() => jsonResponse({ type: "file", sha: FILE_SHA, encoding: "base64", content }));

    await expect(repo(fetchFn).readFile("codeforces/2227/A.cpp")).resolves.toEqual({
      sha: FILE_SHA,
      text: "// 2227A · Lücky\n".repeat(5),
    });
    expect(fetchFn.calls[0]?.url).toBe(CONTENTS);
    expect(requestHeaders(fetchFn, 0)).toMatchObject({
      authorization: `Bearer ${TOKEN}`,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
    });
  });

  it("answers null for a file that isn't there yet", async () => {
    const fetchFn = fakeFetch(() => jsonResponse({ message: "Not Found" }, 404));
    await expect(repo(fetchFn).readFile("codeforces/2227/A.cpp")).resolves.toBeNull();
  });

  it("escapes each part of the path, never the slashes", async () => {
    const fetchFn = fakeFetch(() => jsonResponse({ message: "Not Found" }, 404));
    await repo(fetchFn).readFile("codeforces/gym/102035/A#1.cpp");
    expect(fetchFn.calls[0]?.url).toBe(
      "https://api.github.com/repos/someone/cp-solutions/contents/codeforces/gym/102035/A%231.cpp",
    );
  });
});

describe("writeFile", () => {
  it("creates a file in one commit and returns it", async () => {
    const fetchFn = fakeFetch(() =>
      jsonResponse({ commit: { sha: SHA, html_url: `https://github.com/someone/cp-solutions/commit/${SHA}` } }, 201),
    );

    const commit = await repo(fetchFn).writeFile("codeforces/2227/A.cpp", "int main() {}\n", "2227A: Accepted", null);

    expect(commit).toEqual({ sha: SHA, url: `https://github.com/someone/cp-solutions/commit/${SHA}` });
    const call = fetchFn.calls[0];
    expect(call?.url).toBe(CONTENTS);
    expect(call?.init?.method).toBe("PUT");
    expect(JSON.parse(String(call?.init?.body))).toEqual({
      message: "2227A: Accepted",
      content: base64("int main() {}\n"),
    });
  });

  it("names the blob it replaces when overwriting", async () => {
    const fetchFn = fakeFetch(() =>
      jsonResponse({ commit: { sha: SHA, html_url: `https://github.com/someone/cp-solutions/commit/${SHA}` } }),
    );
    await repo(fetchFn).writeFile("codeforces/2227/A.cpp", "x", "m", FILE_SHA);
    expect(JSON.parse(String(fetchFn.calls[0]?.init?.body))).toMatchObject({ sha: FILE_SHA });
  });
});

describe("findCommit", () => {
  const commit = (sha: string, message: string) => ({
    sha,
    html_url: `https://github.com/someone/cp-solutions/commit/${sha}`,
    commit: { message },
  });

  it("finds the file's commit whose message names the submission, past newer ones", async () => {
    const fetchFn = fakeFetch(() =>
      jsonResponse([
        commit(FILE_SHA, "2227A Lucky Tickets (1000): Accepted, submission 403938099"),
        commit(SHA, "2227A Lucky Tickets (1000): Accepted, submission 403938014\n\nbody"),
      ]),
    );

    await expect(repo(fetchFn).findCommit("codeforces/2227/A.cpp", 403938014)).resolves.toEqual({
      sha: SHA,
      url: `https://github.com/someone/cp-solutions/commit/${SHA}`,
    });
    expect(fetchFn.calls[0]?.url).toBe(
      "https://api.github.com/repos/someone/cp-solutions/commits?path=codeforces%2F2227%2FA.cpp&per_page=20",
    );
  });

  it("answers null when no recent commit names it", async () => {
    const fetchFn = fakeFetch(() => jsonResponse([commit(SHA, "2227A: Accepted, submission 4039380140")]));
    await expect(repo(fetchFn).findCommit("codeforces/2227/A.cpp", 403938014)).resolves.toBeNull();
  });
});

describe("isPrivate", () => {
  it("reads the repo's visibility", async () => {
    const fetchFn = fakeFetch(() => jsonResponse({ private: false, visibility: "public" }));
    await expect(repo(fetchFn).isPrivate()).resolves.toBe(false);
    expect(fetchFn.calls[0]?.url).toBe("https://api.github.com/repos/someone/cp-solutions");
  });

  it("says when the repo can't be seen", async () => {
    const fetchFn = fakeFetch(() => jsonResponse({ message: "Not Found" }, 404));
    await expect(repo(fetchFn).isPrivate()).rejects.toThrow(/someone\/cp-solutions wasn't found/);
  });
});

describe("failures", () => {
  it.each([
    [401, "Bad credentials", false, /GitHub refused GITHUB_SOLUTIONS_TOKEN \(HTTP 401\)/],
    [403, "Resource not accessible by personal access token", false, /can't write to someone\/cp-solutions/],
    [404, "Not Found", false, /someone\/cp-solutions wasn't found, or the token can't see it/],
    [409, "is at abc but expected def", true, /changed while saving/],
    [422, "Invalid request. \"sha\" wasn't supplied.", true, /changed while saving/],
    [500, "Server Error", true, /HTTP 500/],
  ])("HTTP %i: %s", async (status, message, retryable, reason) => {
    const fetchFn = fakeFetch(() => jsonResponse({ message }, status));
    const failure = repo(fetchFn).writeFile("codeforces/2227/A.cpp", "x", "m", null);
    await expect(failure).rejects.toThrow(reason);
    await expect(failure).rejects.toMatchObject({ retryable });
  });

  it("counts a rate limit as worth retrying later", async () => {
    const fetchFn = fakeFetch(() =>
      jsonResponse({ message: "API rate limit exceeded" }, 403, { "x-ratelimit-remaining": "0" }),
    );
    await expect(repo(fetchFn).readFile("a/b.cpp")).rejects.toMatchObject({ retryable: true });
  });

  it.each([
    ["a retry-after header", { message: "Forbidden" }, { "retry-after": "60" }],
    ["its message", { message: "You have exceeded a secondary rate limit." }, {}],
  ])("tells a secondary rate limit from a missing permission by %s", async (_, body, headers) => {
    const fetchFn = fakeFetch(() => jsonResponse(body, 403, headers));
    const failure = repo(fetchFn).writeFile("a/b.cpp", "x", "m", null);
    await expect(failure).rejects.toThrow(/rate limit is used up/);
    await expect(failure).rejects.toMatchObject({ retryable: true });
  });

  it("never puts the token in an error, whether GitHub's reason holds it or not", async () => {
    const page = await repo(fakeFetch(() => textResponse(`<html>${TOKEN}</html>`, 502)))
      .readFile("a/b.cpp")
      .catch((caught: unknown) => caught);
    expect(page).toBeInstanceOf(GitHubApiError);
    expect((page as Error).message).not.toContain(TOKEN);
    expect((page as GitHubApiError).retryable).toBe(true);

    const echoed = await repo(fakeFetch(() => jsonResponse({ message: `Bad token ${TOKEN} given` }, 500)))
      .readFile("a/b.cpp")
      .catch((caught: unknown) => caught);
    expect((echoed as Error).message).toBe("GitHub failed (HTTP 500): Bad token [token] given");
  });

  it("calls a network failure or timeout retryable", async () => {
    const fetchFn = fakeFetch(() => {
      throw new DOMException("timed out", "TimeoutError");
    });
    await expect(repo(fetchFn).readFile("a/b.cpp")).rejects.toMatchObject({
      retryable: true,
      message: expect.stringMatching(/GitHub didn't answer within 10 s/),
    });
  });

  it("refuses a reply it can't read", async () => {
    const fetchFn = fakeFetch(() => jsonResponse({ commit: {} }, 201));
    await expect(repo(fetchFn).writeFile("a/b.cpp", "x", "m", null)).rejects.toThrow(/unexpected reply/);
  });

  it("refuses a folder where a file should be", async () => {
    const fetchFn = fakeFetch(() => jsonResponse([{ type: "file" }]));
    await expect(repo(fetchFn).readFile("codeforces")).rejects.toThrow(/isn't a file/);
  });
});
