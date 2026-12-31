import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CfSubmission } from "@/lib/codeforces/api";
import type { ProblemRow, SubmissionRow } from "@/lib/codeforces/rows";
import { MemoryContestStore } from "@/test/memory-contest-store";
import { AFTER_END_MS, assembleView, liveState, type LiveDeps } from "./live";
import { SETTLE_AFTER_MS } from "./settling";

const START = Date.parse("2026-12-29T14:35:00.000Z");
const NOW = START + 30 * 60_000;

function cf(
  id: number,
  index: string,
  verdict: string | undefined,
  testset = "PRETESTS",
  contestId = 2301,
  passedTestCount = 5,
): CfSubmission {
  return {
    id,
    contestId,
    creationTimeSeconds: START / 1000 + 600,
    problem: { contestId, index, name: `Problem ${index}`, tags: [] },
    author: { participantType: "CONTESTANT" },
    programmingLanguage: "C++20 (GCC 13-64)",
    verdict,
    passedTestCount,
    timeConsumedMillis: 46,
    memoryConsumedBytes: 0,
    testset,
  };
}

let store: MemoryContestStore;
let saved: { problems: ProblemRow[]; submissions: SubmissionRow[] };
let client: { userStatus: ReturnType<typeof vi.fn>; contestStandings: ReturnType<typeof vi.fn>; userFriends: ReturnType<typeof vi.fn>; userInfo: ReturnType<typeof vi.fn> };

function deps(overrides: Partial<LiveDeps> = {}): LiveDeps {
  return {
    isOwner: async () => true,
    connect: () => ({
      store,
      watchStore: {
        readHandle: async () => "Asish_Uchiha",
        insertMissingProblems: async (rows) => {
          saved.problems.push(...rows);
        },
        upsertSubmissions: async (rows) => {
          saved.submissions.push(...rows);
          for (const row of rows) {
            store.submissions.push({
              contestId: row.contest_id ?? "",
              problemId: row.problem_id,
              verdict: row.verdict,
              judgedOnPretests: row.judged_on_pretests,
              passedTestCount: row.passed_test_count,
              submittedAt: row.submitted_at,
            });
            if (row.in_contest && row.contest_id) store.takingPart.add(row.contest_id);
          }
        },
      },
      client: client as unknown as ReturnType<NonNullable<LiveDeps["connect"]>>["client"],
      friends: { keyed: false, envHandles: [] },
    }),
    now: () => NOW,
    ...overrides,
  };
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  store = new MemoryContestStore();
  store.contests.set("2301", {
    contestId: "2301",
    name: "Good Bye 2026",
    kind: "CF",
    startAt: START,
    durationS: 10800,
    phase: "CODING",
    registered: null,
  });
  saved = { problems: [], submissions: [] };
  client = {
    userStatus: vi.fn(async () => [cf(9, "A", "OK"), cf(8, "B", "WRONG_ANSWER"), cf(7, "A", "OK", "TESTS", 2300)]),
    contestStandings: vi.fn(async () => ({
      contest: { id: 2301, name: "Good Bye 2026", phase: "CODING", durationSeconds: 10800 },
      problems: [
        { contestId: 2301, index: "A", name: "First", points: 500, tags: [] },
        { contestId: 2301, index: "B", name: "Second", points: 1000, tags: [] },
      ],
      rows: [],
    })),
    userFriends: vi.fn(async () => []),
    userInfo: vi.fn(async () => []),
  };
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("liveState", () => {
  it("saves your submissions to the round, then answers with the view and the standings", async () => {
    const reply = await liveState({ contestId: "2301" }, deps());

    expect(saved.submissions.map((row) => row.submission_id)).toEqual([9, 8]);
    expect(reply).toMatchObject({
      ok: true,
      view: {
        contestId: "2301",
        takingPart: true,
        problems: [
          { index: "A", name: "First", points: 500, status: "pretests" },
          { index: "B", name: "Second", points: 1000, status: "tried", wrongAttempts: 1 },
        ],
        standings: { problems: ["A", "B"], lines: [], friendsFrom: "none" },
      },
    });
    expect(client.contestStandings).toHaveBeenCalledTimes(1);
  });

  it("asks the standings for your handles from before a rename too", async () => {
    store.handle = "MalluAsishReddy";
    store.previousHandles = ["Asish_Uchiha"];

    await liveState({ contestId: "2301" }, deps());

    expect(client.contestStandings).toHaveBeenCalledWith(2301, ["MalluAsishReddy", "Asish_Uchiha"]);
  });

  it("shows a run that failed on test 1 as that, not as a wrong attempt, as Codeforces' standings count it", async () => {
    client.userStatus.mockResolvedValueOnce([
      cf(9, "A", "OK"),
      cf(8, "B", "WRONG_ANSWER", "PRETESTS", 2301, 0),
      cf(7, "B", "WRONG_ANSWER", "PRETESTS", 2301, 2),
    ]);

    const reply = await liveState({ contestId: "2301" }, deps());

    expect(reply).toMatchObject({
      ok: true,
      view: {
        problems: [
          { index: "A", status: "pretests", wrongAttempts: 0, failedTest1: 0 },
          { index: "B", status: "tried", wrongAttempts: 1, failedTest1: 1 },
        ],
      },
    });
  });

  it("makes a running round yours when you open its view, though you neither registered nor submitted", async () => {
    client.userStatus.mockResolvedValueOnce([]);

    const reply = await liveState({ contestId: "2301" }, deps());

    expect(store.followed).toEqual(new Map([["2301", new Date(NOW).toISOString()]]));
    expect(reply).toMatchObject({
      ok: true,
      view: { takingPart: true, problems: [{ index: "A" }, { index: "B" }], standings: { problems: ["A", "B"] } },
    });
    expect(client.contestStandings).toHaveBeenCalledTimes(1);
  });

  it("reads a finished round's problems and final standings the first time its view is opened", async () => {
    store.contests.set("2301", { ...store.contests.get("2301")!, phase: "FINISHED" });
    store.takingPart.add("2301");
    client.contestStandings.mockResolvedValueOnce({
      contest: { id: 2301, name: "Good Bye 2026", phase: "FINISHED", durationSeconds: 10800 },
      problems: ["A", "B", "C"].map((index) => ({ contestId: 2301, index, name: `Problem ${index}`, points: 500, tags: [] })),
      rows: [],
    });

    const reply = await liveState({ contestId: "2301" }, deps({ now: () => START + 10_800_000 + 2 * AFTER_END_MS }));

    expect(reply).toMatchObject({
      ok: true,
      view: {
        phase: "FINISHED",
        problems: [{ index: "A" }, { index: "B" }, { index: "C" }],
        standings: { final: true, problems: ["A", "B", "C"] },
      },
    });
    expect(client.contestStandings).toHaveBeenCalledTimes(1);
    // Long after the round, your submissions are the sync's to bring.
    expect(client.userStatus).not.toHaveBeenCalled();
  });

  it("reads a finished round's table once more when its view is opened 2 days after the end, then never again", async () => {
    const end = START + 10_800_000;
    store.contests.set("2301", { ...store.contests.get("2301")!, phase: "FINISHED" });
    store.takingPart.add("2301");
    client.contestStandings.mockResolvedValue({
      contest: { id: 2301, name: "Good Bye 2026", phase: "FINISHED", durationSeconds: 10800 },
      problems: [{ contestId: 2301, index: "A", name: "First", points: 500, tags: [] }],
      rows: [],
    });
    const open = (afterEnd: number) => liveState({ contestId: "2301" }, deps({ now: () => end + afterEnd }));

    await open(3_600_000);
    const early = await open(24 * 3_600_000);
    expect(client.contestStandings).toHaveBeenCalledTimes(1);
    expect(early).toMatchObject({ ok: true, view: { standings: { final: true, settled: false } } });

    const late = await open(SETTLE_AFTER_MS + 3_600_000);
    expect(client.contestStandings).toHaveBeenCalledTimes(2);
    expect(late).toMatchObject({ ok: true, view: { standings: { final: true, settled: true } } });

    await open(10 * SETTLE_AFTER_MS);
    expect(client.contestStandings).toHaveBeenCalledTimes(2);
  });

  it("reads no standings for a round you weren't in, opened after its end", async () => {
    client.userStatus.mockResolvedValueOnce([]);

    const reply = await liveState({ contestId: "2301" }, deps({ now: () => START + 10_800_000 + 60_000 }));

    expect(store.followed.size).toBe(0);
    expect(reply).toMatchObject({ ok: true, view: { takingPart: false, standings: null } });
    expect(client.contestStandings).not.toHaveBeenCalled();
  });

  it("asks Codeforces nothing before the round starts, or hours after it ends", async () => {
    await liveState({ contestId: "2301" }, deps({ now: () => START - 1 }));
    await liveState({ contestId: "2301" }, deps({ now: () => START + 10800_000 + AFTER_END_MS }));
    expect(client.userStatus).not.toHaveBeenCalled();
  });

  it("answers from the database when Codeforces fails, saying why the table is empty", async () => {
    client.userStatus.mockRejectedValueOnce(new Error("Codeforces is down"));
    store.takingPart.add("2301");
    client.contestStandings.mockRejectedValueOnce(new Error("Codeforces is down"));

    const reply = await liveState({ contestId: "2301" }, deps());

    expect(reply).toMatchObject({
      ok: true,
      view: { standings: { lines: [], fetchedAt: null, error: "Codeforces is down" } },
    });
  });

  it.each([
    ["everyone but the owner", { isOwner: async () => false }, /signed out/],
    ["no secret key", { connect: null }, /SUPABASE_SECRET_KEY/],
  ])("refuses %s", async (_, overrides, reason) => {
    await expect(liveState({ contestId: "2301" }, deps(overrides))).resolves.toMatchObject({ ok: false, error: expect.stringMatching(reason) });
  });

  it("refuses a round it can't follow", async () => {
    await expect(liveState({ contestId: "../x" }, deps())).resolves.toMatchObject({ ok: false, retryable: false });
    await expect(liveState({ contestId: "9999" }, deps())).resolves.toMatchObject({ ok: false, error: expect.stringMatching(/next contest sync/) });
  });

  it("says why, and lets the page try again, when the database fails", async () => {
    store.failing.add("readContest");
    await expect(liveState({ contestId: "2301" }, deps())).resolves.toEqual({
      ok: false,
      error: "Supabase couldn't readContest: connection reset",
      retryable: true,
    });
  });
});

describe("assembleView", () => {
  it("colours your line by your rating and your friends' by theirs", async () => {
    store.takingPart.add("2301");
    store.friendList = { source: "env", friends: [{ handle: "tourist", rating: 3800 }], fetchedAt: "x" };
    store.standings.set("2301", {
      phase: "CODING",
      problems: [{ index: "A", name: "First", points: 500 }],
      rows: [
        { handles: ["tourist"], rank: 1, points: 500, penalty: 0, yours: false, results: [] },
        { handles: ["Asish_Uchiha"], rank: 9, points: 400, penalty: 0, yours: true, results: [] },
      ],
      fetchedAt: "2026-12-29T15:00:00.000Z",
      lastError: null,
      fetchingUntil: null,
    });

    const view = await assembleView(store, "2301", "env");

    expect(view?.standings?.lines.map((line) => line.rating)).toEqual([3800, 1432]);
  });

  it("colours a line under a handle you had before a rename by your rating too", async () => {
    store.takingPart.add("2301");
    store.handle = "MalluAsishReddy";
    store.previousHandles = ["Asish_Uchiha"];
    store.standings.set("2301", {
      phase: "FINISHED",
      problems: [{ index: "A", name: "First", points: 500 }],
      rows: [{ handles: ["Asish_Uchiha"], rank: 9, points: 400, penalty: 0, yours: true, results: [] }],
      fetchedAt: "2026-12-29T18:00:00.000Z",
      lastError: null,
      fetchingUntil: null,
    });

    const view = await assembleView(store, "2301", "none");

    expect(view?.standings?.lines.map((line) => [line.rating, line.yours])).toEqual([[1432, true]]);
  });

  it("is null for a round the sync hasn't stored", async () => {
    await expect(assembleView(store, "1", "none")).resolves.toBeNull();
  });
});
