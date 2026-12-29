import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { fakeFetch, jsonResponse, requestHeaders, textResponse } from "@/test/fake-fetch";
import contestList from "@/test/fixtures/codeforces/contest.list.json";
import problemsetProblems from "@/test/fixtures/codeforces/problemset.problems.json";
import userRating from "@/test/fixtures/codeforces/user.rating.json";
import userStatus from "@/test/fixtures/codeforces/user.status.json";
import {
  CF_SYNC_USER_AGENT,
  MAX_REPLY_CHARS,
  CodeforcesApiError,
  createCodeforcesClient,
  type CodeforcesClientOptions,
} from "./api";

// Hand-written in Codeforces' documented FAILED shape.
const CALL_LIMIT = { status: "FAILED", comment: "Call limit exceeded" };
const NO_SUCH_HANDLE = { status: "FAILED", comment: "handle: User with handle nobody not found" };

/** A clock that only moves when the client sleeps or a test advances it. */
function fakeClock(start = 1_000_000) {
  let now = start;
  const sleeps: number[] = [];
  return {
    now: () => now,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      now += ms;
    },
    advance: (ms: number) => {
      now += ms;
    },
    sleeps,
  };
}

function clientWith(
  fetchFn: ReturnType<typeof fakeFetch>,
  clock = fakeClock(),
  options: Partial<CodeforcesClientOptions> = {},
) {
  return createCodeforcesClient({ fetch: fetchFn, now: clock.now, sleep: clock.sleep, ...options });
}

/** Answers each call with the next response in turn. */
function replies(...responses: Array<Response | Error>) {
  let index = 0;
  return fakeFetch(() => {
    const next = responses[Math.min(index, responses.length - 1)];
    index += 1;
    if (next instanceof Error) throw next;
    return next?.clone();
  });
}

async function rejection(promise: Promise<unknown>): Promise<CodeforcesApiError> {
  const error = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  if (!(error instanceof CodeforcesApiError)) throw new Error(`expected a CodeforcesApiError, got ${String(error)}`);
  return error;
}

describe("Codeforces API requests", () => {
  it("reads problemset.problems: problems and their solved counts", async () => {
    const fetchFn = fakeFetch(() => jsonResponse(problemsetProblems));
    const { problems, problemStatistics } = await clientWith(fetchFn).problemset();

    expect(fetchFn.calls[0]?.url).toBe("https://codeforces.com/api/problemset.problems");
    expect(problems).toHaveLength(problemsetProblems.result.problems.length);
    expect(problemStatistics).toHaveLength(problemsetProblems.result.problemStatistics.length);
    expect(problems[0]).toEqual({
      contestId: problemsetProblems.result.problems[0]?.contestId,
      index: problemsetProblems.result.problems[0]?.index,
      name: problemsetProblems.result.problems[0]?.name,
      rating: problemsetProblems.result.problems[0]?.rating,
      tags: problemsetProblems.result.problems[0]?.tags,
    });
  });

  it("asks user.status for the whole history when no page is given", async () => {
    const fetchFn = fakeFetch(() => jsonResponse(userStatus));
    const submissions = await clientWith(fetchFn).userStatus("Asish_Uchiha");

    expect(fetchFn.calls[0]?.url).toBe("https://codeforces.com/api/user.status?handle=Asish_Uchiha");
    expect(submissions).toHaveLength(userStatus.result.length);
    expect(submissions[0]?.id).toBe(userStatus.result[0]?.id);
    expect(submissions[0]?.author.participantType).toBe(
      userStatus.result[0]?.author.participantType,
    );
  });

  it("asks user.status for one page when given one", async () => {
    const fetchFn = fakeFetch(() => jsonResponse({ status: "OK", result: [] }));
    await clientWith(fetchFn).userStatus("Asish_Uchiha", { from: 101, count: 100 });

    expect(fetchFn.calls[0]?.url).toBe(
      "https://codeforces.com/api/user.status?handle=Asish_Uchiha&from=101&count=100",
    );
  });

  it("reads user.rating", async () => {
    const fetchFn = fakeFetch(() => jsonResponse(userRating));
    const changes = await clientWith(fetchFn).userRating("Asish_Uchiha");

    expect(fetchFn.calls[0]?.url).toBe("https://codeforces.com/api/user.rating?handle=Asish_Uchiha");
    expect(changes.at(-1)).toEqual({
      contestId: userRating.result.at(-1)?.contestId,
      contestName: userRating.result.at(-1)?.contestName,
      rank: userRating.result.at(-1)?.rank,
      ratingUpdateTimeSeconds: userRating.result.at(-1)?.ratingUpdateTimeSeconds,
      oldRating: userRating.result.at(-1)?.oldRating,
      newRating: userRating.result.at(-1)?.newRating,
    });
  });

  it("asks contest.list without gym contests", async () => {
    const fetchFn = fakeFetch(() => jsonResponse(contestList));
    const contests = await clientWith(fetchFn).contestList();

    expect(fetchFn.calls[0]?.url).toBe("https://codeforces.com/api/contest.list?gym=false");
    expect(contests).toHaveLength(contestList.result.length);
    expect(contests.some((contest) => contest.phase === "BEFORE")).toBe(true);
  });

  it("reads a round's whole standings, keeping the round, its problems and your line", async () => {
    const line = (handle: string, rank: number) => ({
      party: { members: [{ handle }], participantType: "CONTESTANT" },
      rank,
      points: 1500,
      penalty: 0,
      problemResults: [
        { points: 500, rejectedAttemptCount: 0, type: "PRELIMINARY" },
        { points: 0, rejectedAttemptCount: 2, type: "PRELIMINARY" },
      ],
    });
    const fetchFn = fakeFetch(() =>
      jsonResponse({
        status: "OK",
        result: {
          contest: { id: 2301, name: "Good Bye 2026", type: "CF", phase: "CODING", durationSeconds: 10800, startTimeSeconds: 1798554900 },
          problems: [
            { contestId: 2301, index: "A", name: "First", type: "PROGRAMMING", points: 500, tags: [] },
            { contestId: 2301, index: "B", name: "Second", type: "PROGRAMMING", points: 1000, tags: ["math"] },
          ],
          rows: [line("tourist", 1), { not: "a line this client reads" }, line("Asish_Uchiha", 812)],
        },
      }),
    );

    const standings = await clientWith(fetchFn).contestStandings(2301, ["asish_uchiha", "Tourist"]);

    // Codeforces refuses any other parameter on a regular round's standings.
    expect(fetchFn.calls[0]?.url).toBe("https://codeforces.com/api/contest.standings?contestId=2301");
    expect(standings.contest).toMatchObject({ id: 2301, type: "CF", phase: "CODING" });
    expect(standings.problems.map((problem) => [problem.index, problem.points])).toEqual([
      ["A", 500],
      ["B", 1000],
    ]);
    expect(standings.rows.map((row) => row.rank)).toEqual([1, 812]);
    expect(standings.rows[1]).toMatchObject({ problemResults: [{ points: 500 }, { rejectedAttemptCount: 2 }] });
  });

  it("answers no line when the standings don't list you", async () => {
    const fetchFn = fakeFetch(() =>
      jsonResponse({
        status: "OK",
        result: { contest: { id: 1, name: "x", phase: "FINISHED", durationSeconds: 60 }, problems: [], rows: [] },
      }),
    );
    await expect(clientWith(fetchFn).contestStandings(1, ["Asish_Uchiha"])).resolves.toMatchObject({ rows: [] });
  });

  it("refuses a reply too long to read, without retrying", async () => {
    const fetchFn = fakeFetch(() => textResponse("{}", 200, { "content-length": String(MAX_REPLY_CHARS + 1) }));
    const error = await rejection(clientWith(fetchFn).contestStandings(1, ["Asish_Uchiha"]));
    expect(error.message).toMatch(/reply over 64 MB, not read/);
    expect(error.retryable).toBe(false);
    expect(fetchFn.calls).toHaveLength(1);
  });

  it("signs user.friends with the API key, as Codeforces documents", async () => {
    const fetchFn = fakeFetch(() => jsonResponse({ status: "OK", result: ["tourist", "Benq"] }));
    const client = createCodeforcesClient({
      fetch: fetchFn,
      now: () => 1_798_554_900_000,
      sleep: async () => {},
      auth: { key: "key123", secret: "secret456" },
    });

    await expect(client.userFriends()).resolves.toEqual(["tourist", "Benq"]);

    const url = new URL(fetchFn.calls[0]?.url ?? "");
    expect(url.pathname).toBe("/api/user.friends");
    expect(Object.fromEntries([...url.searchParams].filter(([name]) => name !== "apiSig"))).toEqual({
      onlyOnline: "false",
      apiKey: "key123",
      time: "1798554900",
    });
    const sig = url.searchParams.get("apiSig") ?? "";
    const rand = sig.slice(0, 6);
    expect(sig).toMatch(/^\d{6}[0-9a-f]{128}$/);
    expect(sig.slice(6)).toBe(
      createHash("sha512").update(`${rand}/user.friends?apiKey=key123&onlyOnline=false&time=1798554900#secret456`).digest("hex"),
    );
  });

  it("refuses user.friends without a key, before sending anything", async () => {
    const fetchFn = fakeFetch(() => jsonResponse({ status: "OK", result: [] }));
    const error = await rejection(clientWith(fetchFn).userFriends());
    expect(error.message).toMatch(/CF_API_KEY or CF_API_SECRET isn't set/);
    expect(fetchFn.calls).toHaveLength(0);
  });

  it("reads ratings for many handles in one request, and none for none", async () => {
    const fetchFn = fakeFetch(() =>
      jsonResponse({ status: "OK", result: [{ handle: "tourist", rating: 3800 }, { handle: "newbie" }] }),
    );
    const client = clientWith(fetchFn);
    await expect(client.userInfo(["tourist", "newbie"])).resolves.toEqual([
      { handle: "tourist", rating: 3800 },
      { handle: "newbie" },
    ]);
    expect(fetchFn.calls[0]?.url).toBe("https://codeforces.com/api/user.info?handles=tourist%3Bnewbie");
    await expect(client.userInfo([])).resolves.toEqual([]);
    expect(fetchFn.calls).toHaveLength(1);
  });

  it("waits for the slot it shares with the rest of the app", async () => {
    let clock = 1_000_000;
    const sleeps: number[] = [];
    const fetchFn = fakeFetch(() => jsonResponse(userRating));
    const client = createCodeforcesClient({
      fetch: fetchFn,
      now: () => clock,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
      reserve: async () => clock + 1_500,
    });

    await client.userRating("Asish_Uchiha");

    expect(sleeps).toEqual([1_500]);
  });

  it("identifies itself honestly and never caches", async () => {
    const fetchFn = fakeFetch(() => jsonResponse(userRating));
    await clientWith(fetchFn).userRating("Asish_Uchiha");

    expect(requestHeaders(fetchFn, 0)["user-agent"]).toBe(CF_SYNC_USER_AGENT);
    expect(fetchFn.calls[0]?.init?.cache).toBe("no-store");
  });
});

describe("Codeforces' limit of one request every 2 s", () => {
  it("waits out the rest of the gap before the next request", async () => {
    const clock = fakeClock();
    const client = clientWith(fakeFetch(() => jsonResponse(userRating)), clock);

    await client.userRating("Asish_Uchiha");
    expect(clock.sleeps).toEqual([]);

    clock.advance(500);
    await client.userRating("Asish_Uchiha");
    expect(clock.sleeps).toEqual([1_500]);
  });

  it("doesn't wait when 2 s have already passed", async () => {
    const clock = fakeClock();
    const client = clientWith(fakeFetch(() => jsonResponse(userRating)), clock);

    await client.userRating("Asish_Uchiha");
    clock.advance(2_000);
    await client.userRating("Asish_Uchiha");
    expect(clock.sleeps).toEqual([]);
  });
});

describe("retries", () => {
  it("retries 'Call limit exceeded' after a 2 s backoff", async () => {
    const clock = fakeClock();
    const fetchFn = replies(jsonResponse(CALL_LIMIT, 503), jsonResponse(userRating));
    const changes = await clientWith(fetchFn, clock).userRating("Asish_Uchiha");

    expect(changes).toHaveLength(userRating.result.length);
    expect(fetchFn.calls).toHaveLength(2);
    expect(clock.sleeps).toEqual([2_000]);
  });

  it.each([500, 502, 503, 429])("retries an HTTP %i that isn't an API reply", async (status) => {
    const fetchFn = replies(textResponse("<html>Codeforces is busy</html>", status), jsonResponse(userRating));
    await expect(clientWith(fetchFn).userRating("Asish_Uchiha")).resolves.toHaveLength(
      userRating.result.length,
    );
    expect(fetchFn.calls).toHaveLength(2);
  });

  it.each([500, 503, 429])("retries a FAILED reply sent with HTTP %i", async (status) => {
    const busy = { status: "FAILED", comment: "Internal Server Error" };
    const fetchFn = replies(jsonResponse(busy, status), jsonResponse(userRating));
    await expect(clientWith(fetchFn).userRating("Asish_Uchiha")).resolves.toHaveLength(
      userRating.result.length,
    );
    expect(fetchFn.calls).toHaveLength(2);
  });

  it("retries a network error and a timeout", async () => {
    const fetchFn = replies(
      new TypeError("fetch failed"),
      new DOMException("The operation timed out.", "TimeoutError"),
      jsonResponse(userRating),
    );
    await expect(clientWith(fetchFn).userRating("Asish_Uchiha")).resolves.toHaveLength(
      userRating.result.length,
    );
    expect(fetchFn.calls).toHaveLength(3);
  });

  it("gives up after 3 attempts, backing off 2 s then 4 s", async () => {
    const clock = fakeClock();
    const fetchFn = replies(jsonResponse(CALL_LIMIT, 503));
    const error = await rejection(clientWith(fetchFn, clock).userRating("Asish_Uchiha"));

    expect(error.message).toBe("user.rating: Call limit exceeded (after 3 attempts)");
    expect(error.retryable).toBe(true);
    expect(fetchFn.calls).toHaveLength(3);
    expect(clock.sleeps).toEqual([2_000, 4_000]);
  });

  it("reports how a timeout ended", async () => {
    const fetchFn = replies(new DOMException("The operation timed out.", "TimeoutError"));
    const error = await rejection(clientWith(fetchFn).contestList());
    expect(error.message).toBe("contest.list: no reply within 15 s (after 3 attempts)");
  });

  it("reports a network error with its cause", async () => {
    const fetchFn = replies(new TypeError("fetch failed", { cause: new Error("ECONNRESET") }));
    const error = await rejection(clientWith(fetchFn).contestList());
    expect(error.message).toBe("contest.list: network error: fetch failed: ECONNRESET (after 3 attempts)");
  });
});

describe("failures that a retry won't fix", () => {
  it("stops at once on any other FAILED reply, with Codeforces' comment", async () => {
    const fetchFn = replies(jsonResponse(NO_SUCH_HANDLE, 400));
    const error = await rejection(clientWith(fetchFn).userStatus("nobody"));

    expect(error.message).toBe("user.status: handle: User with handle nobody not found");
    expect(error.retryable).toBe(false);
    expect(fetchFn.calls).toHaveLength(1);
  });

  it("stops at once on a reply it can't read", async () => {
    const fetchFn = replies(jsonResponse({ status: "OK", result: [{ id: "not a number" }] }));
    const error = await rejection(clientWith(fetchFn).userStatus("Asish_Uchiha"));

    expect(error.message).toMatch(/^user\.status: unexpected reply shape \(0\.id: /);
    expect(error.retryable).toBe(false);
    expect(fetchFn.calls).toHaveLength(1);
  });

  it("stops at once on a 4xx page that isn't the API", async () => {
    const fetchFn = replies(textResponse("<html>Just a moment...</html>", 403));
    const error = await rejection(clientWith(fetchFn).contestList());

    expect(error.message).toBe("contest.list: HTTP 403, not a Codeforces API reply");
    expect(fetchFn.calls).toHaveLength(1);
  });
});

describe("the run's deadline", () => {
  it("doesn't start a request with under a second left", async () => {
    const clock = fakeClock();
    const fetchFn = fakeFetch(() => jsonResponse(userRating));
    const client = clientWith(fetchFn, clock, { deadline: clock.now() + 900 });

    const error = await rejection(client.userRating("Asish_Uchiha"));
    expect(error.message).toBe("user.rating: out of time for this run");
    expect(fetchFn.calls).toHaveLength(0);
  });

  it("skips a retry that wouldn't fit before the deadline", async () => {
    const clock = fakeClock();
    const fetchFn = replies(jsonResponse(CALL_LIMIT, 503));
    const client = clientWith(fetchFn, clock, { deadline: clock.now() + 2_500 });

    const error = await rejection(client.userRating("Asish_Uchiha"));
    expect(error.message).toBe("user.rating: Call limit exceeded");
    expect(fetchFn.calls).toHaveLength(1);
    expect(clock.sleeps).toEqual([]);
  });
});
