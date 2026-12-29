import { describe, expect, it } from "vitest";
import { buildLiveView, liveProblems, statusOf, type CachedStandings, type ContestSubmission } from "./live-view";

const CONTEST = {
  contestId: "2301",
  name: "Good Bye 2026",
  kind: "CF" as const,
  startAt: Date.parse("2026-12-29T14:35:00.000Z"),
  durationS: 10800,
  phase: "CODING",
};
const at = (minutes: number) => new Date(CONTEST.startAt + minutes * 60_000).toISOString();

function submission(problemId: string, verdict: string, minutes: number, judgedOnPretests = false): ContestSubmission {
  return { problemId, verdict, judgedOnPretests, submittedAt: at(minutes) };
}

const STANDINGS: CachedStandings = {
  phase: "CODING",
  problems: [
    { index: "A", name: "First", points: 500 },
    { index: "B", name: "Second", points: 1000 },
  ],
  rows: [
    {
      handles: ["tourist"],
      rank: 1,
      points: 1480,
      penalty: 0,
      yours: false,
      results: [
        { points: 496, rejected: 0, preliminary: true, time: 240 },
        { points: 984, rejected: 0, preliminary: true, time: 600 },
      ],
    },
    {
      handles: ["Asish_Uchiha"],
      rank: 812,
      points: 452,
      penalty: 0,
      yours: true,
      results: [
        { points: 452, rejected: 1, preliminary: true, time: 1500 },
        { points: 0, rejected: 2, preliminary: true, time: null },
      ],
    },
  ],
  fetchedAt: "2026-12-29T15:00:00.000Z",
  lastError: null,
};

describe("statusOf", () => {
  it.each([
    ["solved on the full tests", [submission("2301A", "WRONG_ANSWER", 5), submission("2301A", "OK", 9)], "solved", 1],
    ["passed on pretests", [submission("2301A", "OK", 9, true)], "pretests", 0],
    ["tried and failed", [submission("2301A", "WRONG_ANSWER", 5), submission("2301A", "TIME_LIMIT_EXCEEDED", 7)], "tried", 2],
    ["being judged", [submission("2301A", "WRONG_ANSWER", 5), submission("2301A", "TESTING", 8)], "testing", 1],
    ["not tried, a compile error aside", [submission("2301A", "COMPILATION_ERROR", 5)], "none", 0],
    ["not tried at all", [], "none", 0],
  ] as const)("%s", (_, submissions, status, wrongAttempts) => {
    expect(statusOf(submissions)).toEqual({ status, wrongAttempts });
  });

  it("counts only the wrong attempts before the Accepted", () => {
    const after = [submission("2301A", "OK", 5), submission("2301A", "WRONG_ANSWER", 9)];
    expect(statusOf(after)).toEqual({ status: "solved", wrongAttempts: 0 });
  });
});

describe("liveProblems", () => {
  it("lists the round's problems in Codeforces' order, from the standings, the problemset and your submissions", () => {
    const problems = liveProblems(
      "2301",
      [{ problemId: "2301B", index: "B", name: "Second (problemset)", points: 1000 }],
      { ...STANDINGS, problems: [{ index: "A", name: "First", points: 500 }] },
      [submission("2301C2", "WRONG_ANSWER", 30), submission("2301C1", "OK", 20, true)],
    );

    expect(problems.map((problem) => [problem.index, problem.name, problem.points, problem.status])).toEqual([
      ["A", "First", 500, "none"],
      ["B", "Second (problemset)", 1000, "none"],
      ["C1", null, null, "pretests"],
      ["C2", null, null, "tried"],
    ]);
  });
});

describe("buildLiveView", () => {
  const parts = {
    contest: CONTEST,
    takingPart: true,
    problems: [],
    submissions: [submission("2301A", "OK", 25, true)],
    standings: STANDINGS,
    ratings: new Map([
      ["tourist", 3800],
      ["asish_uchiha", 1432],
    ]),
    friendsFrom: "api" as const,
  };

  it("puts your and your friends' lines in the table, with ratings for their colours", () => {
    const view = buildLiveView(parts);

    expect(view.standings).toEqual({
      problems: ["A", "B"],
      lines: [
        { handles: ["tourist"], rank: 1, points: 1480, penalty: 0, yours: false, rating: 3800, cells: STANDINGS.rows[0]!.results },
        { handles: ["Asish_Uchiha"], rank: 812, points: 452, penalty: 0, yours: true, rating: 1432, cells: STANDINGS.rows[1]!.results },
      ],
      fetchedAt: STANDINGS.fetchedAt,
      final: false,
      error: null,
      friendsFrom: "api",
    });
    expect(view.problems.map((problem) => problem.status)).toEqual(["pretests", "none"]);
  });

  it("shows no table for a round you aren't in, or before the first read", () => {
    expect(buildLiveView({ ...parts, takingPart: false }).standings).toBeNull();
    expect(buildLiveView({ ...parts, standings: null }).standings).toBeNull();
  });

  it("calls the table final, and the round finished, once read after the system tests", () => {
    const view = buildLiveView({ ...parts, standings: { ...STANDINGS, phase: "FINISHED" } });
    expect(view.phase).toBe("FINISHED");
    expect(view.standings?.final).toBe(true);
  });
});
