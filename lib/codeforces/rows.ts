import type { CfContest, CfProblem, CfProblemset, CfRatingChange, CfSubmission } from "./api";

/** The platform column for every Codeforces row. */
export const CF_PLATFORM = "cf";
/** Codeforces leaves the verdict out while a submission waits in the queue. */
export const PENDING_VERDICT = "TESTING";

const CF_SITE = "https://codeforces.com";
/** Codeforces numbers gym contests from 100000 up. */
const FIRST_GYM_CONTEST_ID = 100_000;
/** Participant types for submissions made during the live contest. */
const LIVE_CONTEST_PARTICIPANTS: ReadonlySet<string> = new Set(["CONTESTANT", "OUT_OF_COMPETITION"]);

// Rows as the cp_ tables store them (see supabase/migrations).

export interface ProblemRow {
  platform: typeof CF_PLATFORM;
  problem_id: string;
  contest_id: string | null;
  problem_index: string;
  name: string;
  rating: number | null;
  tags: string[];
  solved_count: number | null;
  url: string;
  /** Its points in a round scored by points (CF rules); null otherwise. */
  points: number | null;
}

export interface SubmissionRow {
  platform: typeof CF_PLATFORM;
  submission_id: number;
  problem_id: string;
  contest_id: string | null;
  verdict: string;
  time_ms: number;
  memory_kb: number;
  language: string;
  submitted_at: string;
  in_contest: boolean;
  participant_type: string;
  passed_test_count: number;
  /** Judged on pretests only (a live round): an OK is "pretests passed", not final. */
  judged_on_pretests: boolean;
}

/** How a round is scored (cp_contests.kind). */
export const CONTEST_KINDS = ["CF", "ICPC", "IOI"] as const;
export type ContestKind = (typeof CONTEST_KINDS)[number];

/** No `registered`: the API can't tell (the userscript does), so a sync never overwrites it. */
export interface ContestRow {
  platform: typeof CF_PLATFORM;
  contest_id: string;
  name: string;
  phase: string;
  start_at: string | null;
  duration_s: number;
  /** Null for a scoring type Codeforces adds later. */
  kind: ContestKind | null;
}

export interface RatingChangeRow {
  platform: typeof CF_PLATFORM;
  contest_id: string;
  contest_name: string;
  rank: number;
  old_rating: number;
  new_rating: number;
  rated_at: string;
}

type ProblemRef = Pick<CfProblem, "contestId" | "problemsetName" | "index">;

/**
 * Codeforces' own name for a problem: contest id and index ("1985F"), or for
 * a problem outside contests its problemset and index ("acmsguru-100").
 */
export function problemId({ contestId, problemsetName, index }: ProblemRef): string {
  if (contestId !== undefined) return `${contestId}${index}`;
  return `${problemsetName ?? "problemset"}-${index}`;
}

export function problemUrl({ contestId, problemsetName, index }: ProblemRef): string {
  const problem = encodeURIComponent(index);
  if (contestId === undefined) {
    const set = encodeURIComponent(problemsetName ?? "problemset");
    return `${CF_SITE}/problemsets/${set}/problem/99999/${problem}`;
  }
  return `${contestSite(contestId)}/problem/${problem}`;
}

/** Codeforces' submit page for a contest's problem, with the problem picked. */
export function submitUrl(contestId: number, index: string): string {
  return `${contestSite(contestId)}/submit/${encodeURIComponent(index)}`;
}

/** A submission's page, in the contest it was made to. */
export function submissionPageUrl(contestId: number, submissionId: number): string {
  return `${contestSite(contestId)}/submission/${submissionId}`;
}

/** A contest's address: a gym contest lives under /gym, the rest under /contest. */
function contestSite(contestId: number): string {
  const section = contestId >= FIRST_GYM_CONTEST_ID ? "gym" : "contest";
  return `${CF_SITE}/${section}/${contestId}`;
}

export function toProblemRow(problem: CfProblem, solvedCount: number | null = null): ProblemRow {
  return {
    platform: CF_PLATFORM,
    problem_id: problemId(problem),
    contest_id: problem.contestId === undefined ? null : String(problem.contestId),
    problem_index: problem.index,
    name: problem.name,
    rating: problem.rating ?? null,
    tags: problem.tags,
    solved_count: solvedCount,
    url: problemUrl(problem),
    points: problem.points ?? null,
  };
}

/** problemset.problems as rows, each with its solved count. */
export function toProblemsetRows({ problems, problemStatistics }: CfProblemset): ProblemRow[] {
  const solved = new Map(problemStatistics.map((stats) => [problemId(stats), stats.solvedCount]));
  return problems.map((problem) => toProblemRow(problem, solved.get(problemId(problem)) ?? null));
}

/**
 * The problems a batch of submissions points at, once each, so every
 * submission's problem exists before the submission is saved (gym problems,
 * for one, never appear in the problemset).
 */
export function problemsOf(submissions: readonly CfSubmission[]): ProblemRow[] {
  const seen = new Set<string>();
  return submissions.flatMap(({ problem }) => {
    const id = problemId(problem);
    if (seen.has(id)) return [];
    seen.add(id);
    return [toProblemRow(problem)];
  });
}

export function toSubmissionRow(submission: CfSubmission): SubmissionRow {
  const contestId = submission.contestId ?? submission.problem.contestId;
  const { participantType } = submission.author;
  return {
    platform: CF_PLATFORM,
    submission_id: submission.id,
    problem_id: problemId(submission.problem),
    contest_id: contestId === undefined ? null : String(contestId),
    verdict: submission.verdict ?? PENDING_VERDICT,
    time_ms: submission.timeConsumedMillis,
    memory_kb: Math.round(submission.memoryConsumedBytes / 1024),
    language: submission.programmingLanguage,
    submitted_at: isoFromSeconds(submission.creationTimeSeconds),
    in_contest: LIVE_CONTEST_PARTICIPANTS.has(participantType),
    participant_type: participantType,
    passed_test_count: submission.passedTestCount,
    judged_on_pretests: submission.testset === "PRETESTS",
  };
}

export function toRatingChangeRow(change: CfRatingChange): RatingChangeRow {
  return {
    platform: CF_PLATFORM,
    contest_id: String(change.contestId),
    contest_name: change.contestName,
    rank: change.rank,
    old_rating: change.oldRating,
    new_rating: change.newRating,
    rated_at: isoFromSeconds(change.ratingUpdateTimeSeconds),
  };
}

export function toContestRow(contest: CfContest): ContestRow {
  return {
    platform: CF_PLATFORM,
    contest_id: String(contest.id),
    name: contest.name,
    phase: contest.phase,
    start_at: contest.startTimeSeconds === undefined ? null : isoFromSeconds(contest.startTimeSeconds),
    duration_s: contest.durationSeconds,
    kind: isContestKind(contest.type) ? contest.type : null,
  };
}

function isContestKind(value: string | undefined): value is ContestKind {
  return (CONTEST_KINDS as readonly (string | undefined)[]).includes(value);
}

function isoFromSeconds(seconds: number): string {
  return new Date(seconds * 1000).toISOString();
}
