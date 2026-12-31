import { z } from "zod";
import { CodeforcesApiError, type CodeforcesClient } from "@/lib/codeforces/api";
import { problemsOf, toSubmissionRow } from "@/lib/codeforces/rows";
import type { WatchStore } from "@/lib/codeforces/store";
import { contestEnd, contestState } from "./format";
import type { LiveReply, LiveView, StandingsTable } from "./live-protocol";
import { buildLiveView } from "./live-view";
import { friendsFrom, refreshStandings, type FriendsSetup } from "./standings";
import type { ContestStore } from "./store";

/** Your newest submissions read each poll: a round's worth, and then some. */
export const LIVE_PAGE_SIZE = 50;
/** After a round's end, its view keeps checking this long, for the system tests' verdicts. */
export const AFTER_END_MS = 4 * 60 * 60_000;

const requestSchema = z.object({ contestId: z.string().regex(/^\d{1,6}$/) });

export interface LiveDeps {
  isOwner: () => Promise<boolean>;
  /** The database and a Codeforces client, or null when the server can't write (no secret key). */
  connect:
    | (() => {
        store: ContestStore;
        watchStore: WatchStore;
        client: Pick<CodeforcesClient, "userStatus" | "contestStandings" | "userFriends" | "userInfo">;
        friends: FriendsSetup;
      })
    | null;
  now?: () => number;
}

/**
 * The contest view's data from the database alone: the round, its problems
 * and how each stands for you, and your and your friends' lines. The page
 * renders this first; the live route answers with it after bringing things
 * up to date. Null for a round the contest sync hasn't stored.
 */
export async function assembleView(
  store: ContestStore,
  contestId: string,
  from: StandingsTable["friendsFrom"],
): Promise<LiveView | null> {
  const contest = await store.readContest(contestId);
  if (contest === null) return null;
  const [takingPart, problems, submissions, standings, friends, handle, previousHandles, myRating] = await Promise.all([
    store.readTakingPart(contestId),
    store.readProblems(contestId),
    store.readSubmissions(contestId),
    store.readStandings(contestId),
    store.readFriendList(),
    store.readHandle(),
    store.readPreviousHandles(),
    store.readMyRating(),
  ]);
  const ratings = new Map<string, number>();
  for (const friend of friends?.friends ?? []) {
    if (friend.rating !== null) ratings.set(friend.handle.toLowerCase(), friend.rating);
  }
  if (handle && myRating !== null) {
    // A line read before a rename shows your old handle: it's still you.
    for (const yours of [handle, ...previousHandles]) ratings.set(yours.toLowerCase(), myRating);
  }
  return buildLiveView({ contest, takingPart, problems, submissions, standings, ratings, friendsFrom: from });
}

/**
 * One poll of the contest view, for the owner only: your newest submissions
 * from Codeforces (their final verdicts saved, as the watch saves them); a
 * running round you weren't in yet recorded as followed, which makes it
 * yours; then the round's standings when they're due (at most every 5
 * minutes, shared by every open tab), then the view from the database.
 */
export async function liveState(input: unknown, deps: LiveDeps): Promise<LiveReply> {
  if (!(await deps.isOwner())) return refused("You're signed out. Sign in again to follow the round.");
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) return refused("That isn't a round the dashboard can follow.");
  if (!deps.connect) return refused("Following a round isn't set up: the server has no SUPABASE_SECRET_KEY.");

  const { contestId } = parsed.data;
  const now = (deps.now ?? Date.now)();
  const { store, watchStore, client, friends } = deps.connect();
  try {
    const contest = await store.readContest(contestId);
    if (contest === null) return refused("That round isn't in the dashboard's contest list: the next contest sync brings it.");
    const handle = await store.readHandle();
    if (handle === null) return refused("There's no Codeforces account to follow: cp_accounts has no 'cf' row.");

    if (now >= contest.startAt && now < contestEnd(contest) + AFTER_END_MS) {
      await saveYourSubmissions(contestId, handle, client, watchStore);
    }
    let takingPart = await store.readTakingPart(contestId);
    // Opening a running round's view makes it yours (choice 3A), as registering or submitting does:
    // its problems, standings, Today's live panel and the upsolve queue follow from that.
    if (!takingPart && contestState(contest, now) === "running") {
      await store.markFollowed(contestId, new Date(now).toISOString());
      takingPart = true;
    }
    if (takingPart) {
      await refreshStandings(
        contestId,
        { startAt: contest.startAt, endAt: contestEnd(contest) },
        { store, client, handle, previousHandles: await store.readPreviousHandles(), friends, now: deps.now },
      );
    }
    const view = await assembleView(store, contestId, friendsFrom(friends));
    return view ? { ok: true, view } : refused("That round isn't in the dashboard's contest list.");
  } catch (error: unknown) {
    const message = describe(error);
    console.error(`[contests] following round ${contestId} failed:`, message);
    return { ok: false, error: message, retryable: true };
  }
}

/**
 * Your newest submissions from Codeforces, those to this round saved (a new
 * one inserted, a final verdict overwriting): one request. A failure is
 * logged, and the view shows what the database has.
 */
async function saveYourSubmissions(
  contestId: string,
  handle: string,
  client: Pick<CodeforcesClient, "userStatus">,
  watchStore: WatchStore,
): Promise<void> {
  try {
    const submissions = (await client.userStatus(handle, { from: 1, count: LIVE_PAGE_SIZE })).filter(
      (submission) => String(submission.contestId ?? submission.problem.contestId) === contestId,
    );
    if (submissions.length === 0) return;
    await watchStore.insertMissingProblems(problemsOf(submissions));
    await watchStore.upsertSubmissions(submissions.map(toSubmissionRow));
  } catch (error: unknown) {
    console.error(`[contests] couldn't read your submissions to round ${contestId}:`, describe(error));
  }
}

function refused(error: string): LiveReply {
  return { ok: false, error, retryable: false };
}

function describe(error: unknown): string {
  if (error instanceof CodeforcesApiError) return `Codeforces ${error.message}`;
  return error instanceof Error ? error.message : String(error);
}
