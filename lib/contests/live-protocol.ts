import type { ContestKind } from "@/lib/codeforces/rows";

/*
 * The contest view's data: what the live route (app/api/contests/live)
 * answers, and what the page renders first from the database. Types only:
 * the page imports this file, and zod stays out of the browser's bundles.
 */

/** How a problem stands for you: solved, passed pretests, tried and failed, being judged, or not tried. */
export type ProblemStatus = "solved" | "pretests" | "tried" | "testing" | "none";

export interface LiveProblem {
  problemId: string;
  /** "A", "B1". */
  index: string;
  /** Null until the round's problems are known by name. */
  name: string | null;
  /** Its points in a round scored by points; null otherwise. */
  points: number | null;
  status: ProblemStatus;
  /** Judged submissions that weren't Accepted, compile errors left out, as Codeforces counts them: failures on test 1 aren't among them. */
  wrongAttempts: number;
  /** Runs before the first Accepted that failed on test 1: Codeforces doesn't count them as rejected attempts. */
  failedTest1: number;
}

/** One problem's cell in a standings line, as Codeforces gives it. */
export interface StandingsCell {
  /** Points for it: its score in a round scored by points, 1 when solved under ICPC rules, 0 when not. */
  points: number;
  rejected: number;
  /** Judged on pretests only, while the round runs. */
  preliminary: boolean;
  /** Seconds from the party's start when it was solved; null when it wasn't. */
  time: number | null;
}

export interface StandingsLine {
  handles: string[];
  rank: number;
  points: number;
  penalty: number;
  /** Your line. */
  yours: boolean;
  /** The first handle's rating, for its rank colour; null when unknown or unrated. */
  rating: number | null;
  cells: StandingsCell[];
}

/** Your and your friends' lines in a round's standings. */
export interface StandingsTable {
  /** The problems' letters, in the standings' order. */
  problems: string[];
  lines: StandingsLine[];
  /** When Codeforces' standings were last read (ISO); null before the first read. */
  fetchedAt: string | null;
  /** Read after the round finished, system tests and all: its final results. */
  final: boolean;
  /**
   * Read with the round finished and 2 days after its end: nothing reads it again. Codeforces can still take
   * participants out of a table before that, so one that is only `final` is read once more then.
   */
  settled: boolean;
  /** Why the last read failed, when it did; the table is then the one before. */
  error: string | null;
  /** Where your friends came from: user.friends with your API key, CF_FRIEND_HANDLES, or nowhere. */
  friendsFrom: "api" | "env" | "none";
}

export interface LiveView {
  contestId: string;
  name: string;
  kind: ContestKind | null;
  /** Epoch ms. */
  startAt: number;
  durationS: number;
  /** Codeforces' phase, as last seen: BEFORE, CODING, PENDING_SYSTEM_TEST, SYSTEM_TEST or FINISHED. */
  phase: string;
  /** Registered, or submitted to it as a contestant. */
  takingPart: boolean;
  problems: LiveProblem[];
  /** Null for a round you aren't in, or before it starts. */
  standings: StandingsTable | null;
}

export type LiveReply = { ok: true; view: LiveView } | { ok: false; error: string; retryable: boolean };
