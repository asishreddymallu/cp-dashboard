import { CodeforcesApiError, type CodeforcesClient, type CfStandingsRow } from "@/lib/codeforces/api";
import { toProblemRow } from "@/lib/codeforces/rows";
import { DAY_MS } from "@/lib/date";
import { MAX_FRIEND_HANDLES } from "@/lib/env";
import type { StoredLine } from "./live-view";
import { needsRead } from "./settling";
import type { ContestStore, FriendList } from "./store";

/** A round's standings are read from Codeforces at most this often, whoever asks. */
export const STANDINGS_EVERY_MS = 5 * 60_000;
/** A fetch's lease: longer than a big round's 35 MB standings take to read. */
export const STANDINGS_LEASE_MS = 90_000;
/** Your friends are read again after this long. */
export const FRIENDS_EVERY_MS = DAY_MS;
/** The sync looks for a finished round's standings to read for this long after its end (the 2-day settle read included). */
export const FINALIZE_WITHIN_MS = 3 * DAY_MS;

/** Where your friends come from: user.friends needs your API key; CF_FRIEND_HANDLES lists them otherwise. */
export interface FriendsSetup {
  /** CF_API_KEY and CF_API_SECRET are both set. */
  keyed: boolean;
  envHandles: readonly string[];
}

/** A round's times, epoch ms. */
export interface RoundTimes {
  startAt: number;
  endAt: number;
}

export interface StandingsDeps {
  store: ContestStore;
  client: Pick<CodeforcesClient, "contestStandings" | "userFriends" | "userInfo">;
  /** Your Codeforces handle. */
  handle: string;
  /** What it was before a rename: standings and lines under those are yours too. */
  previousHandles: readonly string[];
  friends: FriendsSetup;
  now?: () => number;
}

/** "api" with a key, "env" with CF_FRIEND_HANDLES, "none" with neither. */
export function friendsFrom(setup: FriendsSetup): "api" | "env" | "none" {
  if (setup.keyed) return "api";
  return setup.envHandles.length > 0 ? "env" : "none";
}

/**
 * Your friends, with their ratings: from the daily cache while it's fresh and
 * from the same place, else read again (user.friends, or CF_FRIEND_HANDLES as
 * set now), with their ratings in one user.info request. A failed read keeps
 * the last list. Null when you have no friends set up.
 */
export async function loadFriends(deps: StandingsDeps): Promise<FriendList | null> {
  const now = (deps.now ?? Date.now)();
  const source = friendsFrom(deps.friends);
  if (source === "none") return null;

  const cached = await deps.store.readFriendList();
  const sameEnv = source !== "env" || sameHandles(cached?.friends.map((friend) => friend.handle) ?? [], deps.friends.envHandles);
  if (cached && cached.source === source && sameEnv && now - Date.parse(cached.fetchedAt) < FRIENDS_EVERY_MS) return cached;

  try {
    const handles = (source === "api" ? await deps.client.userFriends() : [...deps.friends.envHandles]).slice(
      0,
      MAX_FRIEND_HANDLES,
    );
    const ratings = await ratingsOf(handles, deps);
    const list: FriendList = {
      source,
      friends: handles.map((handle) => ({ handle, rating: ratings.get(handle.toLowerCase()) ?? null })),
      fetchedAt: new Date(now).toISOString(),
    };
    await deps.store.saveFriendList(list);
    return list;
  } catch (error: unknown) {
    console.error("[contests] couldn't read your friends:", describe(error));
    return cached;
  }
}

/** The handles' ratings by handle (lower case); empty, and logged, when user.info refuses (say, a handle that doesn't exist). */
async function ratingsOf(handles: readonly string[], deps: StandingsDeps): Promise<Map<string, number>> {
  try {
    const users = await deps.client.userInfo(handles);
    return new Map(users.flatMap((user) => (user.rating === undefined ? [] : [[user.handle.toLowerCase(), user.rating] as const])));
  } catch (error: unknown) {
    console.error("[contests] couldn't read your friends' ratings:", describe(error));
    return new Map();
  }
}

/**
 * Reads the round's standings from Codeforces when they're due: the round has
 * started, its table is due a read (not read since the round finished, or read
 * just after it and now 2 days later, the one read that settles it: see
 * settling.ts), and the last read, or the last failed try, is 5 minutes old.
 * Only one request at a time does it (a lease), and it keeps your line and
 * your friends' lines; the round's problems go into cp_problems. Every
 * failure is kept with the table, so a failed read never stops the view.
 */
export async function refreshStandings(contestId: string, round: RoundTimes, deps: StandingsDeps): Promise<void> {
  const now = (deps.now ?? Date.now)();
  if (now < round.startAt) return;
  const cached = await deps.store.readStandings(contestId);
  if (!needsRead(cached, round.endAt, now)) return;
  if (cached?.fetchedAt && now - Date.parse(cached.fetchedAt) < STANDINGS_EVERY_MS) return;
  if (!(await deps.store.claimStandings(contestId, iso(now), iso(now + STANDINGS_LEASE_MS)))) return;

  try {
    const friends = await loadFriends(deps);
    const yours = [deps.handle, ...deps.previousHandles];
    const handles = [...yours, ...(friends?.friends.map((friend) => friend.handle) ?? [])];
    const standings = await deps.client.contestStandings(Number(contestId), handles);
    await deps.store.insertProblems(standings.problems.map((problem) => toProblemRow(problem)));
    await deps.store.saveStandings(contestId, {
      phase: standings.contest.phase,
      problems: standings.problems.map((problem) => ({ index: problem.index, name: problem.name, points: problem.points ?? null })),
      rows: standings.rows.map((row) => lineOf(row, yours)),
      fetchedAt: iso((deps.now ?? Date.now)()),
    });
  } catch (error: unknown) {
    const reason = describe(error);
    console.error(`[contests] couldn't read round ${contestId}'s standings:`, reason);
    // A failure counts as a read: the next one waits the 5 minutes too, so a round whose standings keep
    // failing (a timeout on a big round's tens of megabytes, say) isn't downloaded again on every poll.
    await deps.store.releaseStandings(contestId, reason, iso(now + STANDINGS_EVERY_MS)).catch((releaseError: unknown) => {
      // The lease still runs out on its own after STANDINGS_LEASE_MS.
      console.error(`[contests] couldn't record round ${contestId}'s failed standings read:`, describe(releaseError));
    });
  }
}

/**
 * After a run, the sync reads one finished round's standings that are due: a
 * round you took part in that ended in the last 3 days and whose table hasn't
 * been read since it finished, or was read then and has now waited 2 days
 * (the read that settles it). The Last round card and /contests/<id> keep
 * those tables though no contest view was open at the time. One round a run,
 * as a big round's standings are tens of megabytes. Only logs its failures.
 */
export async function finalizeOneRound(deps: StandingsDeps): Promise<void> {
  const now = (deps.now ?? Date.now)();
  try {
    const rounds = await deps.store.listFinishedRounds(iso(now - FINALIZE_WITHIN_MS));
    const due = rounds.find((round) => needsRead(round.table, round.endAt, now));
    if (due === undefined) return;
    await refreshStandings(due.contestId, due, deps);
  } catch (error: unknown) {
    console.error("[contests] couldn't finalise a round's standings:", describe(error));
  }
}

/** A standings line as cp_contest_standings keeps it; yours when a member has one of `yours` (any case). */
function lineOf(row: CfStandingsRow, yours: readonly string[]): StoredLine {
  const handles = row.party.members.map((member) => member.handle);
  const mine = new Set(yours.map((handle) => handle.toLowerCase()));
  return {
    handles,
    rank: row.rank,
    points: row.points,
    penalty: row.penalty,
    yours: handles.some((member) => mine.has(member.toLowerCase())),
    results: row.problemResults.map((result) => ({
      points: result.points,
      rejected: result.rejectedAttemptCount,
      preliminary: result.type === "PRELIMINARY",
      time: result.bestSubmissionTimeSeconds ?? null,
    })),
  };
}

function sameHandles(a: readonly string[], b: readonly string[]): boolean {
  const key = (handles: readonly string[]) => [...handles].map((handle) => handle.toLowerCase()).sort().join(" ");
  return key(a) === key(b);
}

function describe(error: unknown): string {
  if (error instanceof CodeforcesApiError) return `Codeforces ${error.message}`;
  return error instanceof Error ? error.message : String(error);
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

