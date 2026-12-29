import type { ContestKind } from "@/lib/codeforces/rows";
import type { LiveProblem, LiveView, ProblemStatus, StandingsCell, StandingsTable } from "./live-protocol";

/** Verdicts that aren't a try at the problem, for counting wrong attempts as Codeforces does. */
const NOT_TRIES: ReadonlySet<string> = new Set(["COMPILATION_ERROR", "SKIPPED"]);
const PENDING = "TESTING";
/**
 * Verdicts that stop on a numbered test. Codeforces doesn't count one that
 * stopped on test 1 as a rejected attempt (a first-test failure usually means
 * the wrong file or problem was submitted): the standings' rejectedAttemptCount
 * skips it, as checked against round 2301's standings. A hack (CHALLENGED) and
 * anything else counts.
 */
const TEST_VERDICTS: ReadonlySet<string> = new Set([
  "WRONG_ANSWER",
  "RUNTIME_ERROR",
  "TIME_LIMIT_EXCEEDED",
  "MEMORY_LIMIT_EXCEEDED",
  "IDLENESS_LIMIT_EXCEEDED",
  "PRESENTATION_ERROR",
]);

export interface ContestInfo {
  contestId: string;
  name: string;
  kind: ContestKind | null;
  startAt: number;
  durationS: number;
  phase: string;
}

/** A round's problem as the database knows it. */
export interface ProblemInfo {
  problemId: string;
  index: string;
  name: string | null;
  points: number | null;
}

/** One of your contestant submissions to the round. */
export interface ContestSubmission {
  problemId: string;
  verdict: string;
  judgedOnPretests: boolean;
  /** Tests it passed before stopping, so 0 means it failed on test 1; null when Codeforces didn't say. */
  passedTestCount: number | null;
  /** ISO time. */
  submittedAt: string;
}

/** A line of cp_contest_standings.rows. */
export interface StoredLine {
  handles: string[];
  rank: number;
  points: number;
  penalty: number;
  yours: boolean;
  results: StandingsCell[];
}

/** A cp_contest_standings row. */
export interface CachedStandings {
  phase: string | null;
  problems: { index: string; name: string; points: number | null }[];
  rows: StoredLine[];
  fetchedAt: string | null;
  lastError: string | null;
}

export interface LiveParts {
  contest: ContestInfo;
  takingPart: boolean;
  problems: readonly ProblemInfo[];
  submissions: readonly ContestSubmission[];
  standings: CachedStandings | null;
  /** Ratings by handle, any case: your friends' and yours, for the rank colours. */
  ratings: ReadonlyMap<string, number>;
  friendsFrom: StandingsTable["friendsFrom"];
}

/**
 * The contest view from what the database holds: the round's problems (from
 * its standings, the problemset, and your submissions), how each stands for
 * you, and your and your friends' standings lines.
 */
export function buildLiveView(parts: LiveParts): LiveView {
  const { contest } = parts;
  return {
    contestId: contest.contestId,
    name: contest.name,
    kind: contest.kind,
    startAt: contest.startAt,
    durationS: contest.durationS,
    phase: parts.standings?.phase === "FINISHED" ? "FINISHED" : contest.phase,
    takingPart: parts.takingPart,
    problems: liveProblems(contest.contestId, parts.problems, parts.standings, parts.submissions),
    standings: parts.takingPart ? standingsTable(parts.standings, parts.ratings, parts.friendsFrom) : null,
  };
}

/** The round's problems in order, each with how it stands for you. */
export function liveProblems(
  contestId: string,
  known: readonly ProblemInfo[],
  standings: CachedStandings | null,
  submissions: readonly ContestSubmission[],
): LiveProblem[] {
  const byId = new Map<string, ProblemInfo>();
  for (const problem of standings?.problems ?? []) {
    const problemId = `${contestId}${problem.index}`;
    byId.set(problemId, { problemId, index: problem.index, name: problem.name, points: problem.points });
  }
  for (const problem of known) {
    const seen = byId.get(problem.problemId);
    byId.set(problem.problemId, {
      ...problem,
      name: seen?.name ?? problem.name,
      points: seen?.points ?? problem.points,
    });
  }
  for (const submission of submissions) {
    if (byId.has(submission.problemId) || !submission.problemId.startsWith(contestId)) continue;
    const index = submission.problemId.slice(contestId.length);
    byId.set(submission.problemId, { problemId: submission.problemId, index, name: null, points: null });
  }
  return [...byId.values()]
    .sort((a, b) => a.index.localeCompare(b.index, "en", { numeric: true }))
    .map((problem) => {
      const mine = submissions.filter((submission) => submission.problemId === problem.problemId);
      return { ...problem, ...statusOf(mine) };
    });
}

/** A run that stopped on test 1, which Codeforces doesn't count as a rejected attempt. */
function failedOnTest1(submission: ContestSubmission): boolean {
  return TEST_VERDICTS.has(submission.verdict) && submission.passedTestCount === 0;
}

/**
 * How a problem stands for you, from your submissions to it in the round: the
 * attempts Codeforces counts as wrong, and apart from them the runs that
 * failed on test 1, which it doesn't count.
 */
export function statusOf(submissions: readonly ContestSubmission[]): {
  status: ProblemStatus;
  wrongAttempts: number;
  failedTest1: number;
} {
  const ordered = [...submissions].sort((a, b) => Date.parse(a.submittedAt) - Date.parse(b.submittedAt));
  const firstAccepted = ordered.findIndex((submission) => submission.verdict === "OK");
  const before = firstAccepted === -1 ? ordered : ordered.slice(0, firstAccepted);
  const failed = before.filter(
    (submission) => submission.verdict !== "OK" && submission.verdict !== PENDING && !NOT_TRIES.has(submission.verdict),
  );
  const failedTest1 = failed.filter(failedOnTest1).length;
  const wrongAttempts = failed.length - failedTest1;
  if (firstAccepted !== -1) {
    const final = ordered.some((submission) => submission.verdict === "OK" && !submission.judgedOnPretests);
    return { status: final ? "solved" : "pretests", wrongAttempts, failedTest1 };
  }
  if (ordered.some((submission) => submission.verdict === PENDING)) return { status: "testing", wrongAttempts, failedTest1 };
  return { status: failed.length > 0 ? "tried" : "none", wrongAttempts, failedTest1 };
}

/** Your and your friends' lines, each with its rating for the rank colour; null before any read. */
function standingsTable(
  standings: CachedStandings | null,
  ratings: ReadonlyMap<string, number>,
  friendsFrom: StandingsTable["friendsFrom"],
): StandingsTable | null {
  if (standings === null) return null;
  return {
    problems: standings.problems.map((problem) => problem.index),
    lines: standings.rows.map((row) => ({
      handles: row.handles,
      rank: row.rank,
      points: row.points,
      penalty: row.penalty,
      yours: row.yours,
      rating: ratings.get((row.handles[0] ?? "").toLowerCase()) ?? null,
      cells: row.results,
    })),
    fetchedAt: standings.fetchedAt,
    final: standings.phase === "FINISHED",
    error: standings.lastError,
    friendsFrom,
  };
}
