import type { ProblemRow } from "@/lib/codeforces/rows";
import type { CachedStandings, ContestInfo, ContestSubmission, ProblemInfo } from "@/lib/contests/live-view";
import type { ContestStore, FriendList, StandingsToSave } from "@/lib/contests/store";

interface StandingsRow extends CachedStandings {
  fetchingUntil: string | null;
}

/** An in-memory ContestStore that keeps cp_contest_standings' lease and cp_friend_lists' one list. */
export class MemoryContestStore implements ContestStore {
  handle: string | null = "Asish_Uchiha";
  /** cp_accounts.previous_handles. */
  previousHandles: string[] = [];
  readonly contests = new Map<string, ContestInfo & { registered: boolean | null }>();
  readonly takingPart = new Set<string>();
  readonly problems: ProblemInfo[] = [];
  readonly submissions: (ContestSubmission & { contestId: string })[] = [];
  readonly standings = new Map<string, StandingsRow>();
  readonly insertedProblems: ProblemRow[] = [];
  friendList: FriendList | null = null;
  myRating: number | null = 1432;
  /** Calls that should fail, by method name. */
  readonly failing = new Set<keyof ContestStore>();

  private check(method: keyof ContestStore): void {
    if (this.failing.has(method)) throw new Error(`Supabase couldn't ${method}: connection reset`);
  }

  async readHandle() {
    return this.handle;
  }
  async readPreviousHandles() {
    return this.previousHandles;
  }
  async readContest(contestId: string) {
    this.check("readContest");
    return this.contests.get(contestId) ?? null;
  }
  async readTakingPart(contestId: string) {
    return this.takingPart.has(contestId);
  }
  /** Rounds marked as followed, with when: cp_contests.followed_at. */
  readonly followed = new Map<string, string>();
  async markFollowed(contestId: string, at: string) {
    this.check("markFollowed");
    if (!this.followed.has(contestId)) this.followed.set(contestId, at);
    this.takingPart.add(contestId);
  }
  async readProblems(contestId: string) {
    return this.problems.filter((problem) => problem.problemId.startsWith(contestId));
  }
  async readSubmissions(contestId: string) {
    return this.submissions.filter((submission) => submission.contestId === contestId);
  }
  async readStandings(contestId: string) {
    const row = this.standings.get(contestId);
    if (!row) return null;
    const { fetchingUntil: _lease, ...standings } = row;
    void _lease;
    return standings;
  }
  async claimStandings(contestId: string, now: string, until: string) {
    this.check("claimStandings");
    const row = this.standings.get(contestId) ?? { phase: null, problems: [], rows: [], fetchedAt: null, lastError: null, fetchingUntil: null };
    if (row.fetchingUntil !== null && row.fetchingUntil >= now) return false;
    this.standings.set(contestId, { ...row, fetchingUntil: until });
    return true;
  }
  async saveStandings(contestId: string, table: StandingsToSave) {
    this.check("saveStandings");
    this.standings.set(contestId, { ...table, lastError: null, fetchingUntil: null });
  }
  async releaseStandings(contestId: string, error: string, retryAt: string) {
    const row = this.standings.get(contestId);
    if (row) this.standings.set(contestId, { ...row, fetchingUntil: retryAt, lastError: error });
  }
  async insertProblems(rows: readonly ProblemRow[]) {
    this.insertedProblems.push(...rows);
  }
  async readFriendList() {
    return this.friendList;
  }
  async saveFriendList(list: FriendList) {
    this.friendList = list;
  }
  async readMyRating() {
    return this.myRating;
  }
  /** Rounds you're in that Codeforces calls finished and that ended after `since`, each with how its table was last read. */
  async listFinishedRounds(since: string) {
    this.check("listFinishedRounds");
    return [...this.takingPart].flatMap((id) => {
      const contest = this.contests.get(id);
      if (!contest || contest.phase !== "FINISHED") return [];
      const endAt = contest.startAt + contest.durationS * 1000;
      if (endAt <= Date.parse(since)) return [];
      const table = this.standings.get(id);
      return [{ contestId: id, startAt: contest.startAt, endAt, table: table ? { phase: table.phase, fetchedAt: table.fetchedAt } : null }];
    });
  }
}
