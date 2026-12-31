import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CfStandings, CfStandingsRow } from "@/lib/codeforces/api";
import { MemoryContestStore } from "@/test/memory-contest-store";
import { SETTLE_AFTER_MS } from "./settling";
import {
  FINALIZE_WITHIN_MS,
  finalizeOneRound,
  FRIENDS_EVERY_MS,
  loadFriends,
  refreshStandings,
  STANDINGS_EVERY_MS,
  type StandingsDeps,
} from "./standings";

const START = Date.parse("2026-12-29T14:35:00.000Z");
const NOW = START + 30 * 60_000;
const HOUR = 3_600_000;
/** Good Bye 2026's times: it ran 3 hours. */
const ROUND = { startAt: START, endAt: START + 10_800_000 };

function line(handle: string, rank: number): CfStandingsRow {
  return {
    party: { members: [{ handle }], participantType: "CONTESTANT" },
    rank,
    points: 500,
    penalty: 0,
    problemResults: [
      { points: 496, rejectedAttemptCount: 0, type: "PRELIMINARY", bestSubmissionTimeSeconds: 240 },
      { points: 0, rejectedAttemptCount: 2, type: "PRELIMINARY" },
    ],
  };
}

const STANDINGS: CfStandings = {
  contest: { id: 2301, name: "Good Bye 2026", type: "CF", phase: "CODING", durationSeconds: 10800, startTimeSeconds: START / 1000 },
  problems: [
    { contestId: 2301, index: "A", name: "First", points: 500, tags: [] },
    { contestId: 2301, index: "B", name: "Second", points: 1000, tags: [] },
  ],
  rows: [line("tourist", 1), line("Asish_Uchiha", 812)],
};

let store: MemoryContestStore;
let client: { contestStandings: ReturnType<typeof vi.fn>; userFriends: ReturnType<typeof vi.fn>; userInfo: ReturnType<typeof vi.fn> };

function deps(overrides: Partial<StandingsDeps> = {}): StandingsDeps {
  return {
    store,
    client: client as unknown as StandingsDeps["client"],
    handle: "Asish_Uchiha",
    previousHandles: [],
    friends: { keyed: true, envHandles: [] },
    now: () => NOW,
    ...overrides,
  };
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  store = new MemoryContestStore();
  client = {
    contestStandings: vi.fn(async () => STANDINGS),
    userFriends: vi.fn(async () => ["tourist"]),
    userInfo: vi.fn(async () => [{ handle: "tourist", rating: 3800 }]),
  };
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("refreshStandings", () => {
  it("reads the standings for you and your friends, keeping your lines and the round's problems", async () => {
    await refreshStandings("2301", ROUND, deps());

    expect(client.contestStandings).toHaveBeenCalledWith(2301, ["Asish_Uchiha", "tourist"]);
    const saved = await store.readStandings("2301");
    expect(saved).toEqual({
      phase: "CODING",
      problems: [
        { index: "A", name: "First", points: 500 },
        { index: "B", name: "Second", points: 1000 },
      ],
      rows: [
        {
          handles: ["tourist"],
          rank: 1,
          points: 500,
          penalty: 0,
          yours: false,
          results: [
            { points: 496, rejected: 0, preliminary: true, time: 240 },
            { points: 0, rejected: 2, preliminary: true, time: null },
          ],
        },
        expect.objectContaining({ handles: ["Asish_Uchiha"], rank: 812, yours: true }),
      ],
      fetchedAt: new Date(NOW).toISOString(),
      lastError: null,
    });
    expect(store.insertedProblems.map((problem) => [problem.problem_id, problem.points])).toEqual([
      ["2301A", 500],
      ["2301B", 1000],
    ]);
  });

  it("asks for, and marks as yours, a line under a handle you had before a rename", async () => {
    await refreshStandings("2301", ROUND, deps({ handle: "MalluAsishReddy", previousHandles: ["Asish_Uchiha"] }));

    expect(client.contestStandings).toHaveBeenCalledWith(2301, ["MalluAsishReddy", "Asish_Uchiha", "tourist"]);
    const saved = await store.readStandings("2301");
    expect(saved?.rows.map((row) => [row.handles[0], row.yours])).toEqual([["tourist", false], ["Asish_Uchiha", true]]);
  });

  it("reads them at most every 5 minutes, and not before the round starts", async () => {
    await refreshStandings("2301", ROUND, deps());
    await refreshStandings("2301", ROUND, deps({ now: () => NOW + STANDINGS_EVERY_MS - 1 }));
    expect(client.contestStandings).toHaveBeenCalledTimes(1);
    await refreshStandings("2301", ROUND, deps({ now: () => NOW + STANDINGS_EVERY_MS }));
    expect(client.contestStandings).toHaveBeenCalledTimes(2);

    await refreshStandings("2306", { startAt: START + 7 * 86_400_000, endAt: START + 7 * 86_400_000 + 10_800_000 }, deps());
    expect(client.contestStandings).toHaveBeenCalledTimes(2);
  });

  it("holds a table read after the round finished until 2 days have passed, then reads it once more and never again", async () => {
    const FINAL: CfStandings = { ...STANDINGS, contest: { ...STANDINGS.contest, phase: "FINISHED" } };
    client.contestStandings.mockResolvedValue(FINAL);
    const at = (ms: number) => deps({ now: () => ROUND.endAt + ms });

    await refreshStandings("2301", ROUND, at(2 * HOUR));
    await refreshStandings("2301", ROUND, at(24 * HOUR));
    await refreshStandings("2301", ROUND, at(SETTLE_AFTER_MS - 1));
    expect(client.contestStandings).toHaveBeenCalledTimes(1);

    await refreshStandings("2301", ROUND, at(SETTLE_AFTER_MS + HOUR));
    expect(client.contestStandings).toHaveBeenCalledTimes(2);
    expect((await store.readStandings("2301"))?.fetchedAt).toBe(new Date(ROUND.endAt + SETTLE_AFTER_MS + HOUR).toISOString());

    await refreshStandings("2301", ROUND, at(10 * SETTLE_AFTER_MS));
    expect(client.contestStandings).toHaveBeenCalledTimes(2);
  });

  it("keeps reading a table until it was read with the round finished", async () => {
    await refreshStandings("2301", ROUND, deps({ now: () => ROUND.endAt + 60_000 }));
    await refreshStandings("2301", ROUND, deps({ now: () => ROUND.endAt + 60_000 + STANDINGS_EVERY_MS }));

    expect(client.contestStandings).toHaveBeenCalledTimes(2);
  });

  it("leaves the read to a request that already holds the lease", async () => {
    await store.claimStandings("2301", new Date(NOW).toISOString(), new Date(NOW + 60_000).toISOString());
    await refreshStandings("2301", ROUND, deps({ now: () => NOW + 1_000 }));
    expect(client.contestStandings).not.toHaveBeenCalled();
  });

  it("keeps the last table and says why when Codeforces fails", async () => {
    await refreshStandings("2301", ROUND, deps());
    client.contestStandings.mockRejectedValueOnce(new Error("socket hang up"));

    await refreshStandings("2301", ROUND, deps({ now: () => NOW + STANDINGS_EVERY_MS }));

    const kept = await store.readStandings("2301");
    expect(kept?.rows).toHaveLength(2);
    expect(kept?.lastError).toBe("socket hang up");
  });

  it("counts a failed read toward the 5 minutes, so polls don't download the standings again and again", async () => {
    client.contestStandings.mockRejectedValueOnce(new Error("contest.standings: request timed out after 15 s"));
    await refreshStandings("2301", ROUND, deps());

    await refreshStandings("2301", ROUND, deps({ now: () => NOW + 30_000 }));
    await refreshStandings("2301", ROUND, deps({ now: () => NOW + STANDINGS_EVERY_MS - 1 }));
    expect(client.contestStandings).toHaveBeenCalledTimes(1);

    await refreshStandings("2301", ROUND, deps({ now: () => NOW + STANDINGS_EVERY_MS + 1 }));
    expect(client.contestStandings).toHaveBeenCalledTimes(2);
    expect((await store.readStandings("2301"))?.lastError).toBeNull();
  });
});

describe("loadFriends", () => {
  it("reads your friends with your API key, with their ratings, and keeps them for a day", async () => {
    const list = await loadFriends(deps());

    expect(list).toEqual({ source: "api", friends: [{ handle: "tourist", rating: 3800 }], fetchedAt: new Date(NOW).toISOString() });
    await loadFriends(deps({ now: () => NOW + FRIENDS_EVERY_MS - 1 }));
    expect(client.userFriends).toHaveBeenCalledTimes(1);
    await loadFriends(deps({ now: () => NOW + FRIENDS_EVERY_MS }));
    expect(client.userFriends).toHaveBeenCalledTimes(2);
  });

  it("uses CF_FRIEND_HANDLES without a key, and reads again when the list changes", async () => {
    const envDeps = deps({ friends: { keyed: false, envHandles: ["tourist"] } });
    await expect(loadFriends(envDeps)).resolves.toMatchObject({ source: "env", friends: [{ handle: "tourist" }] });
    expect(client.userFriends).not.toHaveBeenCalled();

    client.userInfo.mockResolvedValueOnce([{ handle: "tourist", rating: 3800 }, { handle: "Benq" }]);
    await loadFriends(deps({ friends: { keyed: false, envHandles: ["tourist", "Benq"] } }));
    expect(store.friendList?.friends).toEqual([
      { handle: "tourist", rating: 3800 },
      { handle: "Benq", rating: null },
    ]);
  });

  it("has nobody without a key or a list", async () => {
    await expect(loadFriends(deps({ friends: { keyed: false, envHandles: [] } }))).resolves.toBeNull();
  });

  it("keeps the last list when Codeforces fails, and goes without ratings when user.info refuses", async () => {
    await loadFriends(deps());
    client.userFriends.mockRejectedValueOnce(new Error("Codeforces is down"));
    await expect(loadFriends(deps({ now: () => NOW + FRIENDS_EVERY_MS }))).resolves.toMatchObject({ friends: [{ handle: "tourist" }] });

    client.userInfo.mockRejectedValueOnce(new Error("handles: User with handle nobody not found"));
    const list = await loadFriends(deps({ friends: { keyed: false, envHandles: ["nobody"] } }));
    expect(list?.friends).toEqual([{ handle: "nobody", rating: null }]);
  });
});

describe("finalizeOneRound", () => {
  const END = START + 10_800_000;
  const LATER = END + 2 * 3_600_000;
  const FINAL: CfStandings = { ...STANDINGS, contest: { ...STANDINGS.contest, phase: "FINISHED" } };

  function finishedRound(contestId: string, startAt = START) {
    store.contests.set(contestId, {
      contestId,
      name: `Round ${contestId}`,
      kind: "CF",
      startAt,
      durationS: 10_800,
      phase: "FINISHED",
      registered: true,
    });
    store.takingPart.add(contestId);
  }

  it("reads a finished round's final standings once the contest view is closed", async () => {
    finishedRound("2301");
    client.contestStandings.mockResolvedValueOnce(FINAL);

    await finalizeOneRound(deps({ now: () => LATER }));

    expect(client.contestStandings).toHaveBeenCalledWith(2301, ["Asish_Uchiha", "tourist"]);
    expect((await store.readStandings("2301"))?.phase).toBe("FINISHED");
  });

  it("reads one round a run, leaving the rest for the next", async () => {
    finishedRound("2301");
    finishedRound("2302");

    await finalizeOneRound(deps({ now: () => LATER }));

    expect(client.contestStandings).toHaveBeenCalledTimes(1);
  });

  it("reads a finished round once more 2 days after its end, then leaves it", async () => {
    finishedRound("2301");
    store.standings.set("2301", { phase: "FINISHED", problems: [], rows: [], fetchedAt: new Date(END + HOUR).toISOString(), lastError: null, fetchingUntil: null });
    client.contestStandings.mockResolvedValue(FINAL);

    await finalizeOneRound(deps({ now: () => END + SETTLE_AFTER_MS - 1 }));
    expect(client.contestStandings).not.toHaveBeenCalled();

    await finalizeOneRound(deps({ now: () => END + SETTLE_AFTER_MS + 60_000 }));
    expect(client.contestStandings).toHaveBeenCalledTimes(1);

    await finalizeOneRound(deps({ now: () => END + SETTLE_AFTER_MS + 20 * 60_000 }));
    expect(client.contestStandings).toHaveBeenCalledTimes(1);
  });

  it("leaves a round that ended over 3 days ago", async () => {
    finishedRound("2299", LATER - FINALIZE_WITHIN_MS - 10_800_000 - 1);

    await finalizeOneRound(deps({ now: () => LATER }));

    expect(client.contestStandings).not.toHaveBeenCalled();
  });

  it("leaves a round that isn't finished, or one you weren't in", async () => {
    finishedRound("2301");
    store.contests.set("2301", { ...store.contests.get("2301")!, phase: "SYSTEM_TEST" });
    finishedRound("2302");
    store.takingPart.delete("2302");

    await finalizeOneRound(deps({ now: () => LATER }));

    expect(client.contestStandings).not.toHaveBeenCalled();
  });

  it("only logs when the database fails", async () => {
    finishedRound("2301");
    store.failing.add("listFinishedRounds");

    await expect(finalizeOneRound(deps({ now: () => LATER }))).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledWith(
      "[contests] couldn't finalise a round's standings:",
      "Supabase couldn't listFinishedRounds: connection reset",
    );
  });
});
