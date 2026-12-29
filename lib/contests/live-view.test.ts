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

/** `passedTestCount` is the tests passed before it stopped: 0 means it failed on test 1. */
function submission(
  problemId: string,
  verdict: string,
  minutes: number,
  judgedOnPretests = false,
  passedTestCount: number | null = 3,
): ContestSubmission {
  return { problemId, verdict, judgedOnPretests, submittedAt: at(minutes), passedTestCount };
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
    expect(statusOf(submissions)).toEqual({ status, wrongAttempts, failedTest1: 0 });
  });

  it("counts only the wrong attempts before the Accepted", () => {
    const after = [submission("2301A", "OK", 5), submission("2301A", "WRONG_ANSWER", 9)];
    expect(statusOf(after)).toEqual({ status: "solved", wrongAttempts: 0, failedTest1: 0 });
  });
});

/*
 * Codeforces doesn't count a run that failed on test 1 as a rejected attempt:
 * its standings' rejectedAttemptCount skips it (checked against round 2301's
 * standings: 163 of 163 attempt counts, 12 of which this changes), as it
 * skips a compile error. A run that got past test 1 and failed later counts.
 */
describe("statusOf and a failure on test 1", () => {
  const onTest1 = (verdict: string, minutes: number) => submission("2301A", verdict, minutes, true, 0);

  it("counts it apart from the wrong attempts, so the view can say 'failed test 1' instead", () => {
    const tried = [onTest1("WRONG_ANSWER", 5), submission("2301A", "OK", 9)];

    expect(statusOf(tried)).toEqual({ status: "solved", wrongAttempts: 0, failedTest1: 1 });
  });

  it("is still a try that failed when it's all you have", () => {
    expect(statusOf([onTest1("WRONG_ANSWER", 5)])).toEqual({ status: "tried", wrongAttempts: 0, failedTest1: 1 });
    expect(statusOf([onTest1("WRONG_ANSWER", 5), submission("2301A", "TESTING", 8)])).toEqual({
      status: "testing",
      wrongAttempts: 0,
      failedTest1: 1,
    });
  });

  it("counts a run that passed test 1 and failed a later one as a wrong attempt", () => {
    const later = submission("2301A", "WRONG_ANSWER", 5, true, 1);

    expect(statusOf([later])).toEqual({ status: "tried", wrongAttempts: 1, failedTest1: 0 });
  });

  it("keeps the two counts apart when you have both", () => {
    const mixed = [
      onTest1("WRONG_ANSWER", 3),
      submission("2301A", "TIME_LIMIT_EXCEEDED", 5, true, 3),
      onTest1("MEMORY_LIMIT_EXCEEDED", 7),
      submission("2301A", "OK", 9),
    ];

    expect(statusOf(mixed)).toEqual({ status: "solved", wrongAttempts: 1, failedTest1: 2 });
  });

  it.each([
    "WRONG_ANSWER",
    "RUNTIME_ERROR",
    "TIME_LIMIT_EXCEEDED",
    "MEMORY_LIMIT_EXCEEDED",
    "IDLENESS_LIMIT_EXCEEDED",
    "PRESENTATION_ERROR",
  ])("treats %s on test 1 that way", (verdict) => {
    expect(statusOf([onTest1(verdict, 5)])).toMatchObject({ wrongAttempts: 0, failedTest1: 1 });
  });

  it("still counts a hack, and anything whose test count is unknown", () => {
    expect(statusOf([onTest1("CHALLENGED", 5)])).toMatchObject({ wrongAttempts: 1, failedTest1: 0 });
    expect(statusOf([submission("2301A", "WRONG_ANSWER", 5, true, null)])).toMatchObject({
      wrongAttempts: 1,
      failedTest1: 0,
    });
  });

  it("leaves out a failure on test 1 made after the Accepted, like any other", () => {
    const after = [submission("2301A", "OK", 5), onTest1("WRONG_ANSWER", 9)];

    expect(statusOf(after)).toEqual({ status: "solved", wrongAttempts: 0, failedTest1: 0 });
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

    expect(problems.every((problem) => problem.failedTest1 === 0)).toBe(true);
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
