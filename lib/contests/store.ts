import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { CF_PLATFORM, CONTEST_KINDS, type ProblemRow } from "@/lib/codeforces/rows";
import { supabaseReason } from "@/lib/supabase/reason";
import type { CachedStandings, ContestInfo, ContestSubmission, ProblemInfo, StoredLine } from "./live-view";
import type { ReadTable } from "./settling";

/** Your friends as cached in cp_friend_lists. */
export interface FriendList {
  source: "api" | "env";
  friends: { handle: string; rating: number | null }[];
  /** ISO time. */
  fetchedAt: string;
}

/** A finished round you took part in, with how its standings were last read. */
export interface FinishedRound {
  contestId: string;
  /** Epoch ms. */
  startAt: number;
  endAt: number;
  /** Null when its standings haven't been read at all. */
  table: ReadTable | null;
}

export interface StandingsToSave {
  phase: string;
  problems: CachedStandings["problems"];
  rows: StoredLine[];
  /** ISO time. */
  fetchedAt: string;
}

/**
 * What the contest view reads and writes. Reads work with the signed-in
 * session (RLS lets the owner read); writes need the secret key.
 */
export interface ContestStore {
  readHandle(): Promise<string | null>;
  /** What your Codeforces account was called before a rename, oldest first; empty without one. */
  readPreviousHandles(): Promise<string[]>;
  readContest(contestId: string): Promise<(ContestInfo & { registered: boolean | null }) | null>;
  /** Registered, submitted to it as a contestant, or followed in its view while it ran (cp_my_contests). */
  readTakingPart(contestId: string): Promise<boolean>;
  /** Records that you opened the round's view while it ran, which makes it yours; the first time is kept. */
  markFollowed(contestId: string, at: string): Promise<void>;
  readProblems(contestId: string): Promise<ProblemInfo[]>;
  /** Your contestant submissions to the round. */
  readSubmissions(contestId: string): Promise<ContestSubmission[]>;
  readStandings(contestId: string): Promise<CachedStandings | null>;
  /** Takes the round's fetch lease until `until` when no fetch holds it at `now`; false when one does. */
  claimStandings(contestId: string, now: string, until: string): Promise<boolean>;
  saveStandings(contestId: string, standings: StandingsToSave): Promise<void>;
  /**
   * After a failed fetch: keeps the last table, says why, and holds the lease
   * until `retryAt`, so a failure counts toward the spacing between fetches.
   */
  releaseStandings(contestId: string, error: string, retryAt: string): Promise<void>;
  /** Adds the round's problems the problemset hasn't brought yet. */
  insertProblems(rows: readonly ProblemRow[]): Promise<void>;
  readFriendList(): Promise<FriendList | null>;
  saveFriendList(list: FriendList): Promise<void>;
  /** Your rating after your latest rated round; null while unrated. */
  readMyRating(): Promise<number | null>;
  /** Rounds Codeforces calls finished that you took part in and that ended after `since`, each with how its table was last read. */
  listFinishedRounds(since: string): Promise<FinishedRound[]>;
}

const contestRowsSchema = z.array(
  z.object({
    contest_id: z.string(),
    name: z.string(),
    kind: z.enum(CONTEST_KINDS).nullable(),
    start_at: z.string().nullable(),
    duration_s: z.number().int(),
    phase: z.string(),
    registered: z.boolean().nullable(),
  }),
);
const idRowsSchema = z.array(z.object({ contest_id: z.string() }));
const finishedRowsSchema = z.array(z.object({ contest_id: z.string(), start_at: z.string(), end_at: z.string() }));
const problemRowsSchema = z.array(
  z.object({ problem_id: z.string(), problem_index: z.string(), name: z.string(), points: z.number().nullable() }),
);
const submissionRowsSchema = z.array(
  z.object({
    problem_id: z.string(),
    verdict: z.string(),
    judged_on_pretests: z.boolean(),
    passed_test_count: z.number().int().nullable(),
    submitted_at: z.string(),
  }),
);
const cellSchema = z.object({
  points: z.number(),
  rejected: z.number().int(),
  preliminary: z.boolean(),
  time: z.number().int().nullable(),
});
const standingsRowsSchema = z.array(
  z.object({
    phase: z.string().nullable(),
    problems: z.array(z.object({ index: z.string(), name: z.string(), points: z.number().nullable() })),
    rows: z.array(
      z.object({
        handles: z.array(z.string()),
        rank: z.number().int(),
        points: z.number(),
        penalty: z.number().int(),
        yours: z.boolean(),
        results: z.array(cellSchema),
      }),
    ),
    fetched_at: z.string().nullable(),
    last_error: z.string().nullable(),
  }),
);
const friendRowsSchema = z.array(
  z.object({
    source: z.enum(["api", "env"]),
    friends: z.array(z.object({ handle: z.string(), rating: z.number().int().nullable() })),
    fetched_at: z.string(),
  }),
);
const handleRowsSchema = z.array(z.object({ handle: z.string() }));
const previousHandleRowsSchema = z.array(z.object({ previous_handles: z.array(z.string()) }));
const ratingRowsSchema = z.array(z.object({ new_rating: z.number().int() }));
const tableRowsSchema = z.array(
  z.object({ contest_id: z.string(), phase: z.string().nullable(), fetched_at: z.string().nullable() }),
);
/** A round's problems and your submissions to it: a round has a dozen problems, and you a few dozen submissions. */
const ROUND_LIMIT = 200;

export function createSupabaseContestStore(supabase: SupabaseClient): ContestStore {
  async function rows<T>(what: string, schema: z.ZodType<T>, query: PromiseLike<{ data: unknown; error: { message: string } | null; status: number }>): Promise<T> {
    const { data, error, status } = await query;
    if (error) throw new Error(`Supabase couldn't read ${what}: ${supabaseReason(error, status)}`);
    const parsed = schema.safeParse(data);
    if (!parsed.success) throw new Error(`Supabase returned ${what} in an unexpected shape.`);
    return parsed.data;
  }

  async function write(action: string, query: PromiseLike<{ error: { message: string } | null; status: number }>): Promise<void> {
    const { error, status } = await query;
    if (error) throw new Error(`Supabase couldn't ${action}: ${supabaseReason(error, status)}`);
  }

  const standings = () => supabase.from("cp_contest_standings");

  return {
    async readHandle() {
      const found = await rows("the Codeforces account", handleRowsSchema, supabase.from("cp_accounts").select("handle").eq("platform", CF_PLATFORM));
      return found[0]?.handle ?? null;
    },

    async readPreviousHandles() {
      const found = await rows(
        "the Codeforces account",
        previousHandleRowsSchema,
        supabase.from("cp_accounts").select("previous_handles").eq("platform", CF_PLATFORM),
      );
      return found[0]?.previous_handles ?? [];
    },

    async readContest(contestId) {
      const [row] = await rows(
        "the round",
        contestRowsSchema,
        supabase
          .from("cp_contests")
          .select("contest_id, name, kind, start_at, duration_s, phase, registered")
          .eq("platform", CF_PLATFORM)
          .eq("contest_id", contestId),
      );
      if (!row?.start_at) return null;
      return {
        contestId: row.contest_id,
        name: row.name,
        kind: row.kind,
        startAt: Date.parse(row.start_at),
        durationS: row.duration_s,
        phase: row.phase,
        registered: row.registered,
      };
    },

    async readTakingPart(contestId) {
      const found = await rows(
        "your rounds",
        idRowsSchema,
        supabase.from("cp_my_contests").select("contest_id").eq("platform", CF_PLATFORM).eq("contest_id", contestId),
      );
      return found.length > 0;
    },

    async markFollowed(contestId, at) {
      await write(
        "record that you're following the round",
        supabase
          .from("cp_contests")
          .update({ followed_at: at })
          .eq("platform", CF_PLATFORM)
          .eq("contest_id", contestId)
          .is("followed_at", null),
      );
    },

    async readProblems(contestId) {
      const found = await rows(
        "the round's problems",
        problemRowsSchema,
        supabase
          .from("cp_problems")
          .select("problem_id, problem_index, name, points")
          .eq("platform", CF_PLATFORM)
          .eq("contest_id", contestId)
          .limit(ROUND_LIMIT),
      );
      return found.map((row) => ({ problemId: row.problem_id, index: row.problem_index, name: row.name, points: row.points }));
    },

    async readSubmissions(contestId) {
      const found = await rows(
        "your submissions to the round",
        submissionRowsSchema,
        supabase
          .from("cp_submissions")
          .select("problem_id, verdict, judged_on_pretests, passed_test_count, submitted_at")
          .eq("platform", CF_PLATFORM)
          .eq("contest_id", contestId)
          .eq("in_contest", true)
          .order("submitted_at", { ascending: true })
          .limit(ROUND_LIMIT),
      );
      return found.map((row) => ({
        problemId: row.problem_id,
        verdict: row.verdict,
        judgedOnPretests: row.judged_on_pretests,
        passedTestCount: row.passed_test_count,
        submittedAt: row.submitted_at,
      }));
    },

    async readStandings(contestId) {
      const [row] = await rows(
        "the round's standings",
        standingsRowsSchema,
        standings()
          .select("phase, problems, rows, fetched_at, last_error")
          .eq("platform", CF_PLATFORM)
          .eq("contest_id", contestId),
      );
      if (!row) return null;
      return { phase: row.phase, problems: row.problems, rows: row.rows, fetchedAt: row.fetched_at, lastError: row.last_error };
    },

    async claimStandings(contestId, now, until) {
      await write(
        "make room for the round's standings",
        standings().upsert({ platform: CF_PLATFORM, contest_id: contestId }, { onConflict: "platform,contest_id", ignoreDuplicates: true }),
      );
      const claimed = await rows(
        "the standings lease",
        idRowsSchema,
        standings()
          .update({ fetching_until: until })
          .eq("platform", CF_PLATFORM)
          .eq("contest_id", contestId)
          // Quoted: a timestamp's ":" and "." are reserved inside or=(…).
          .or(`fetching_until.is.null,fetching_until.lt."${now}"`)
          .select("contest_id"),
      );
      return claimed.length > 0;
    },

    async saveStandings(contestId, table) {
      await write(
        "save the round's standings",
        standings()
          .update({
            phase: table.phase,
            problems: table.problems,
            rows: table.rows,
            fetched_at: table.fetchedAt,
            fetching_until: null,
            last_error: null,
          })
          .eq("platform", CF_PLATFORM)
          .eq("contest_id", contestId),
      );
    },

    async releaseStandings(contestId, error, retryAt) {
      await write(
        "record the failed standings read",
        standings()
          .update({ fetching_until: retryAt, last_error: error.slice(0, 300) })
          .eq("platform", CF_PLATFORM)
          .eq("contest_id", contestId),
      );
    },

    async insertProblems(problemRows) {
      if (problemRows.length === 0) return;
      await write(
        "add the round's problems",
        supabase.from("cp_problems").upsert([...problemRows], { onConflict: "platform,problem_id", ignoreDuplicates: true }),
      );
    },

    async readFriendList() {
      const [row] = await rows(
        "your friends",
        friendRowsSchema,
        supabase.from("cp_friend_lists").select("source, friends, fetched_at").eq("platform", CF_PLATFORM),
      );
      return row ? { source: row.source, friends: row.friends, fetchedAt: row.fetched_at } : null;
    },

    async saveFriendList(list) {
      await write(
        "keep your friends",
        supabase
          .from("cp_friend_lists")
          .upsert(
            { platform: CF_PLATFORM, source: list.source, friends: list.friends, fetched_at: list.fetchedAt },
            { onConflict: "platform" },
          ),
      );
    },

    async readMyRating() {
      const [row] = await rows(
        "your rating",
        ratingRowsSchema,
        supabase
          .from("cp_rating_changes")
          .select("new_rating")
          .eq("platform", CF_PLATFORM)
          .order("rated_at", { ascending: false })
          .limit(1),
      );
      return row?.new_rating ?? null;
    },

    async listFinishedRounds(since) {
      const finished = await rows(
        "your finished rounds",
        finishedRowsSchema,
        supabase
          .from("cp_my_contests")
          .select("contest_id, start_at, end_at")
          .eq("platform", CF_PLATFORM)
          .eq("phase", "FINISHED")
          .gt("end_at", since),
      );
      if (finished.length === 0) return [];
      const tables = await rows(
        "their standings",
        tableRowsSchema,
        standings()
          .select("contest_id, phase, fetched_at")
          .eq("platform", CF_PLATFORM)
          .in(
            "contest_id",
            finished.map((row) => row.contest_id),
          ),
      );
      const read = new Map(tables.map((row) => [row.contest_id, { phase: row.phase, fetchedAt: row.fetched_at }] as const));
      return finished.map((row) => ({
        contestId: row.contest_id,
        startAt: Date.parse(row.start_at),
        endAt: Date.parse(row.end_at),
        table: read.get(row.contest_id) ?? null,
      }));
    },
  };
}
