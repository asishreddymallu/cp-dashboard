import { describe, expect, it } from "vitest";
import {
  commitMessage,
  languageMatches,
  recordedSubmissionId,
  solutionFile,
  solutionPath,
  type SolutionDetails,
} from "./file";

const DETAILS: SolutionDetails = {
  problemId: "2227A",
  name: "Lucky Tickets",
  rating: 1000,
  tags: ["greedy", "math"],
  submissionId: 403938014,
  timeMs: 46,
  memoryKb: 3600,
  codeforcesLanguage: "C++20 (GCC 13-64)",
  // 21:14 in India
  submittedAt: "2026-12-28T15:44:00.000Z",
  language: "cpp",
  code: "int main() {}\n",
};

describe("solutionPath", () => {
  it("files a problem under its contest, named by its index and language", () => {
    expect(solutionPath("2227A", "cpp")).toBe("codeforces/2227/A.cpp");
    expect(solutionPath("2000G2", "python")).toBe("codeforces/2000/G2.py");
  });

  it("keeps gym problems in their own folder", () => {
    expect(solutionPath("102035A", "cpp")).toBe("codeforces/gym/102035/A.cpp");
  });

  it("refuses what isn't a problem id", () => {
    expect(() => solutionPath("../etc", "cpp")).toThrow(/problem id/);
  });
});

describe("solutionFile", () => {
  it("starts the code with a header in the language's line comments", () => {
    expect(solutionFile(DETAILS)).toBe(
      [
        "// 2227A · Lucky Tickets",
        "// https://codeforces.com/contest/2227/problem/A",
        "// Rating 1000 · greedy, math",
        "// Accepted: https://codeforces.com/contest/2227/submission/403938014",
        "// 46 ms · 3600 KB · C++20 (GCC 13-64) · 28 Dec 2026, 21:14 IST · as sent from the dashboard",
        "",
        "int main() {}",
        "",
      ].join("\n"),
    );
  });

  it("uses # for Python and ends the file with a newline", () => {
    const file = solutionFile({
      ...DETAILS,
      language: "python",
      codeforcesLanguage: "PyPy 3-64",
      code: "print(1)",
    });
    expect(file.startsWith("# 2227A · Lucky Tickets\n# https://")).toBe(true);
    expect(file.endsWith("\n\nprint(1)\n")).toBe(true);
  });

  it("says when a problem has no rating or tags yet", () => {
    const file = solutionFile({ ...DETAILS, rating: null, tags: [] });
    expect(file).toContain("// Unrated · no tags\n");
  });

  it("keeps the header to its lines whatever the name holds", () => {
    const file = solutionFile({ ...DETAILS, name: "Evil\nint x = 1;\r\n// */", tags: ["a\nb"] });
    const header = file.split("\n").slice(0, 5);
    expect(header.every((line) => line.startsWith("// "))).toBe(true);
    expect(header[0]).toBe("// 2227A · Evil int x = 1; // */");
  });
});

describe("recordedSubmissionId", () => {
  it("reads which submission a file holds from its header", () => {
    expect(recordedSubmissionId(solutionFile(DETAILS))).toBe(403938014);
    expect(recordedSubmissionId(solutionFile({ ...DETAILS, language: "python" }))).toBe(403938014);
    expect(recordedSubmissionId(solutionFile({ ...DETAILS, problemId: "102035A" }))).toBe(403938014);
  });

  it("is null for a file the dashboard didn't write", () => {
    expect(recordedSubmissionId("int main() {}\n")).toBeNull();
    expect(recordedSubmissionId(solutionFile(DETAILS).replace("// Accepted", "// x"))).toBeNull();
  });
});

describe("commitMessage", () => {
  it("names the problem, its rating and the submission", () => {
    expect(commitMessage(DETAILS)).toBe("2227A Lucky Tickets (1000): Accepted, submission 403938014");
    expect(commitMessage({ ...DETAILS, rating: null })).toBe("2227A Lucky Tickets: Accepted, submission 403938014");
  });
});

describe("languageMatches", () => {
  it.each([
    ["cpp", "C++20 (GCC 13-64)", true],
    ["cpp", "GNU G++20 11.2.0 (64 bit, winlibs)", true],
    ["cpp", "Clang++20 Diagnostics", true],
    ["cpp", "PyPy 3-64", false],
    ["python", "PyPy 3-64", true],
    ["python", "Python 3", true],
    ["python", "C++17 (GCC 7-32)", false],
  ] as const)("%s and Codeforces' %s: %s", (language, codeforces, matches) => {
    expect(languageMatches(language, codeforces)).toBe(matches);
  });
});
