import { describe, expect, it } from "vitest";
import contestList from "@/test/fixtures/codeforces/contest.list.json";
import problemsetProblems from "@/test/fixtures/codeforces/problemset.problems.json";
import userRating from "@/test/fixtures/codeforces/user.rating.json";
import userStatus from "@/test/fixtures/codeforces/user.status.json";
import type { CfContest, CfProblemset, CfRatingChange, CfSubmission } from "./api";
import {
  PENDING_VERDICT,
  problemId,
  problemUrl,
  problemsOf,
  toContestRow,
  toProblemsetRows,
  toRatingChangeRow,
  toSubmissionRow,
} from "./rows";

const submissions: CfSubmission[] = userStatus.result;
const problemset: CfProblemset = problemsetProblems.result;
const ratingChanges: CfRatingChange[] = userRating.result;
const contests: CfContest[] = contestList.result;

function submission(id: number): CfSubmission {
  const found = submissions.find((s) => s.id === id);
  if (!found) throw new Error(`fixture has no submission ${id}`);
  return found;
}

/** The newest recorded submission: 2305C in a live Div. 3 round. */
const NEWEST = submission(403486266);
/** A recorded practice submission that failed. */
const PRACTICE = submission(394450814);

describe("problem ids and links", () => {
  it("joins the contest id and index, as Codeforces writes them", () => {
    expect(problemId({ contestId: 1985, index: "F" })).toBe("1985F");
    expect(problemId({ contestId: 2000, index: "G2" })).toBe("2000G2");
  });

  it("uses the problemset name for a problem outside any contest", () => {
    expect(problemId({ problemsetName: "acmsguru", index: "100" })).toBe("acmsguru-100");
  });

  it("links contest, gym and problemset problems", () => {
    expect(problemUrl({ contestId: 1985, index: "F" })).toBe(
      "https://codeforces.com/contest/1985/problem/F",
    );
    expect(problemUrl({ contestId: 104_114, index: "A" })).toBe(
      "https://codeforces.com/gym/104114/problem/A",
    );
    expect(problemUrl({ problemsetName: "acmsguru", index: "100" })).toBe(
      "https://codeforces.com/problemsets/acmsguru/problem/99999/100",
    );
  });
});

describe("toProblemsetRows", () => {
  const rows = toProblemsetRows(problemset);

  it("keeps every problem", () => {
    expect(rows).toHaveLength(problemset.problems.length);
  });

  it("carries the rating, tags and solved count", () => {
    expect(rows.find((row) => row.problem_id === "2276G")).toEqual({
      platform: "cf",
      problem_id: "2276G",
      contest_id: "2276",
      problem_index: "G",
      name: "Elimination of Players",
      rating: 2100,
      tags: ["combinatorics", "dp", "math"],
      solved_count: 529,
      url: "https://codeforces.com/contest/2276/problem/G",
      points: null,
    });
  });

  it("leaves the rating empty while Codeforces hasn't rated a problem", () => {
    expect(rows.find((row) => row.problem_id === "2305H")?.rating).toBeNull();
  });

  it("leaves the solved count empty when there are no statistics for a problem", () => {
    const [first] = problemset.problems;
    if (!first) throw new Error("empty problemset fixture");
    expect(toProblemsetRows({ problems: [first], problemStatistics: [] })[0]?.solved_count).toBeNull();
  });
});

describe("toSubmissionRow", () => {
  it("maps a live-contest submission", () => {
    expect(toSubmissionRow(NEWEST)).toEqual({
      platform: "cf",
      submission_id: 403486266,
      problem_id: "2305C",
      contest_id: "2305",
      verdict: "OK",
      time_ms: 359,
      memory_kb: 0,
      language: "C++20 (GCC 13-64)",
      submitted_at: "2026-12-24T15:27:08.000Z",
      in_contest: true,
      participant_type: "CONTESTANT",
      passed_test_count: 7,
      judged_on_pretests: false,
    });
  });

  it("marks a verdict judged on pretests only, so its Accepted isn't final yet", () => {
    expect(toSubmissionRow({ ...NEWEST, testset: "PRETESTS" }).judged_on_pretests).toBe(true);
    expect(toSubmissionRow({ ...NEWEST, testset: undefined }).judged_on_pretests).toBe(false);
  });

  it("maps a practice submission", () => {
    expect(toSubmissionRow(PRACTICE)).toMatchObject({
      submission_id: 394450814,
      problem_id: "1696B",
      verdict: "WRONG_ANSWER",
      submitted_at: "2026-10-13T21:04:20.000Z",
      in_contest: false,
      participant_type: "PRACTICE",
      passed_test_count: 1,
    });
  });

  it("marks a submission still in the queue as TESTING", () => {
    expect(PENDING_VERDICT).toBe("TESTING");
    expect(toSubmissionRow({ ...NEWEST, verdict: undefined }).verdict).toBe("TESTING");
  });

  it.each([
    ["OUT_OF_COMPETITION", true],
    ["VIRTUAL", false],
    ["MANAGER", false],
  ])("counts a %s submission as in a contest: %s", (participantType, inContest) => {
    const row = toSubmissionRow({ ...NEWEST, author: { participantType } });
    expect(row.in_contest).toBe(inContest);
  });

  it("rounds memory to whole kilobytes", () => {
    expect(toSubmissionRow({ ...NEWEST, memoryConsumedBytes: 921_600 }).memory_kb).toBe(900);
    expect(toSubmissionRow({ ...NEWEST, memoryConsumedBytes: 1_700 }).memory_kb).toBe(2);
  });

  it("falls back to the problem's contest when the submission has none", () => {
    const row = toSubmissionRow({ ...NEWEST, contestId: undefined });
    expect(row.contest_id).toBe("2305");
  });
});

describe("problemsOf", () => {
  it("lists each problem the submissions point at once, without a solved count", () => {
    const rows = problemsOf([NEWEST, PRACTICE, { ...NEWEST, id: 1 }]);

    expect(rows.map((row) => row.problem_id)).toEqual(["2305C", "1696B"]);
    expect(rows.every((row) => row.solved_count === null)).toBe(true);
  });

  it("covers a gym problem that the problemset never lists", () => {
    const gym: CfSubmission = {
      ...NEWEST,
      contestId: 104_114,
      problem: { contestId: 104_114, index: "A", name: "Gym warm-up", tags: [] },
    };
    expect(problemsOf([gym])).toEqual([
      {
        platform: "cf",
        problem_id: "104114A",
        contest_id: "104114",
        problem_index: "A",
        name: "Gym warm-up",
        rating: null,
        tags: [],
        solved_count: null,
        url: "https://codeforces.com/gym/104114/problem/A",
        points: null,
      },
    ]);
  });
});

describe("toRatingChangeRow", () => {
  it("maps the latest recorded rating change", () => {
    const latest = ratingChanges.at(-1);
    if (!latest) throw new Error("empty rating fixture");

    expect(toRatingChangeRow(latest)).toEqual({
      platform: "cf",
      contest_id: "2305",
      contest_name: "Codeforces Round 1143 (Div. 3)",
      rank: 4711,
      old_rating: 1579,
      new_rating: 1493,
      rated_at: "2026-12-24T17:15:00.000Z",
    });
  });
});

describe("toContestRow", () => {
  it("maps an upcoming contest and leaves registration out", () => {
    const upcoming = contests.find((contest) => contest.id === 2307);
    if (!upcoming) throw new Error("fixture has no contest 2307");

    expect(toContestRow(upcoming)).toEqual({
      platform: "cf",
      contest_id: "2307",
      name: "Codeforces Round (Div. 2)",
      phase: "BEFORE",
      start_at: "2027-01-07T14:35:00.000Z",
      duration_s: 7200,
      kind: "CF",
    });
  });

  it("keeps a problem's points, and leaves a scoring type it doesn't know empty", () => {
    const [first] = contests;
    if (!first) throw new Error("empty contest fixture");
    expect(toContestRow({ ...first, type: "ICPC" }).kind).toBe("ICPC");
    expect(toContestRow({ ...first, type: "TEAMS" }).kind).toBeNull();
    expect(toContestRow({ ...first, type: undefined }).kind).toBeNull();
    expect(toProblemsetRows({ problems: [{ contestId: 1, index: "A", name: "x", points: 500, tags: [] }], problemStatistics: [] })[0]?.points).toBe(500);
  });

  it("leaves the start empty when Codeforces gives none", () => {
    const [first] = contests;
    if (!first) throw new Error("empty contest fixture");
    expect(toContestRow({ ...first, startTimeSeconds: undefined }).start_at).toBeNull();
  });
});
