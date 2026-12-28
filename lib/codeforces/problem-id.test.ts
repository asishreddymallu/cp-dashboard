import { describe, expect, test } from "vitest";
import { PROBLEM_ID, problemFromUrl, problemIdFrom, problemPageUrl, submissionUrl, submitPageUrl } from "./problem-id";

describe("PROBLEM_ID", () => {
  test.each(["1985F", "4A1", "102035A", "1985F2"])("takes %s", (id) => {
    expect(PROBLEM_ID.test(id)).toBe(true);
  });

  test.each(["1985f", "F1985", "1985", "1234567A", "1985ABCDE", "1985F/", ""])("turns down %j", (id) => {
    expect(PROBLEM_ID.test(id)).toBe(false);
  });
});

describe("problemFromUrl", () => {
  test.each([
    ["https://codeforces.com/problemset/problem/1985/F", "1985F"],
    ["https://codeforces.com/contest/1985/problem/F?locale=en#statement", "1985F"],
    ["https://codeforces.com/gym/102035/problem/A", "102035A"],
    ["https://codeforces.com/problemset/problem/4/A1", "4A1"],
  ])("finds the problem in %s", (url, problemId) => {
    expect(problemFromUrl(url)).toEqual({ problemId, url: url.split(/[?#]/)[0] });
  });

  test.each([
    "https://evil.example/problemset/problem/1985/F",
    "http://codeforces.com/problemset/problem/1985/F",
    "https://codeforces.com/blog/entry/1",
    "https://codeforces.com/problemset/problem/1985/ABCDE",
    "not a url",
  ])("turns down %s", (url) => {
    expect(problemFromUrl(url)).toBeNull();
  });
});

describe("problemIdFrom", () => {
  test.each([
    ["1985F", "1985F"],
    [" 1985 f ", "1985F"],
    ["cf1985f", "1985F"],
    ["CF 1985 F2", "1985F2"],
    ["https://codeforces.com/contest/1985/problem/F", "1985F"],
    ["codeforces.com/problemset/problem/1985/F?locale=en", "1985F"],
    ["http://m1.codeforces.com/gym/102035/problem/a", "102035A"],
  ])("reads %j as %s", (input, problemId) => {
    expect(problemIdFrom(input)).toBe(problemId);
  });

  test.each([
    "",
    "   ",
    "F1985",
    "1985",
    "https://atcoder.jp/contests/abc300/tasks/abc300_a",
    "https://evilcodeforces.com/contest/1985/problem/F",
    "https://codeforces.com/blog/entry/1",
    "../etc/passwd",
  ])("finds no problem in %j", (input) => {
    expect(problemIdFrom(input)).toBeNull();
  });
});

describe("problemPageUrl", () => {
  test.each([
    ["1985F", "https://codeforces.com/contest/1985/problem/F"],
    ["1985F2", "https://codeforces.com/contest/1985/problem/F2"],
    ["102035A", "https://codeforces.com/gym/102035/problem/A"],
  ])("links %s to %s", (problemId, url) => {
    expect(problemPageUrl(problemId)).toBe(url);
  });

  test("refuses what isn't a problem id", () => {
    expect(() => problemPageUrl("acmsguru-100")).toThrow("Not a Codeforces problem id: acmsguru-100");
  });
});

describe("submitPageUrl", () => {
  test.each([
    ["1985F", "https://codeforces.com/contest/1985/submit/F"],
    ["1985F2", "https://codeforces.com/contest/1985/submit/F2"],
    ["102035A", "https://codeforces.com/gym/102035/submit/A"],
  ])("sends %s to its contest's submit page with the problem picked: %s", (problemId, url) => {
    expect(submitPageUrl(problemId)).toBe(url);
  });

  test("refuses what isn't a problem id", () => {
    expect(() => submitPageUrl("1985")).toThrow("Not a Codeforces problem id: 1985");
  });
});

describe("submissionUrl", () => {
  test.each([
    ["1985F", 401152398, "https://codeforces.com/contest/1985/submission/401152398"],
    ["102035A", 7, "https://codeforces.com/gym/102035/submission/7"],
  ])("links %s's submission %i to %s", (problemId, submissionId, url) => {
    expect(submissionUrl(problemId, submissionId)).toBe(url);
  });
});
