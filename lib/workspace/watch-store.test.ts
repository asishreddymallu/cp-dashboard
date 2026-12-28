import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from "vitest";
import type { WatchReply, WatchRequest } from "@/lib/codeforces/watch-protocol";
import type { KeyValueStore } from "./browser-store";
import { CHECK_EVERY_MS, RETRY_AFTER_MS, STOP_AFTER_MS } from "./verdict-watch";
import { createVerdictWatches, RETURN_GAP_MS, type Timers, type VerdictWatchOptions } from "./watch-store";

const PRESS = Date.parse("2026-12-28T10:00:00.000Z");
const SINCE = PRESS / 1000 - 5;
const PROBLEM = "2305C";

const WAITING: WatchReply = { ok: true, handle: "Asish_Uchiha", since: SINCE, submission: null, saved: false };
const ACCEPTED: WatchReply = {
  ...WAITING,
  submission: {
    id: 9,
    verdict: "OK",
    passedTestCount: 12,
    timeMs: 46,
    memoryKb: 3240,
    url: "https://codeforces.com/contest/2305/submission/9",
    pretests: false,
  },
  saved: true,
};

function memoryStore(): KeyValueStore & { entries: Map<string, string> } {
  const entries = new Map<string, string>();
  return {
    entries,
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  };
}

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

/** A clock and timers that move only when the test says. */
function fakeTime(start = PRESS) {
  let clock = start;
  let ids = 0;
  const queue: { id: number; at: number; run: () => void }[] = [];
  const timers: Timers = {
    set: (run, ms) => {
      ids += 1;
      queue.push({ id: ids, at: clock + ms, run });
      return ids;
    },
    clear: (handle) => {
      const index = queue.findIndex((timer) => timer.id === handle);
      if (index !== -1) queue.splice(index, 1);
    },
  };
  async function advance(ms: number): Promise<void> {
    const end = clock + ms;
    for (;;) {
      queue.sort((a, b) => a.at - b.at);
      const next = queue[0];
      if (next === undefined || next.at > end) break;
      queue.shift();
      clock = next.at;
      next.run();
      await settle();
    }
    clock = end;
  }
  return { now: () => clock, timers, advance };
}

/** The watch route, answering each check with the next scripted reply (waiting once they run out). */
function scriptedRoute(...replies: (WatchReply | Error)[]) {
  const requests: WatchRequest[] = [];
  const check = vi.fn(async (request: WatchRequest) => {
    requests.push(request);
    const reply = replies.shift() ?? WAITING;
    if (reply instanceof Error) throw reply;
    return reply;
  });
  return { check, requests };
}

function watchesWith(route: ReturnType<typeof scriptedRoute>, time = fakeTime(), options: Partial<VerdictWatchOptions> = {}) {
  return {
    time,
    watches: createVerdictWatches({ storage: () => null, check: route.check, now: time.now, timers: time.timers, ...options }),
  };
}

let errors: MockInstance<typeof console.error>;

beforeEach(() => {
  errors = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  errors.mockRestore();
});

describe("checking", () => {
  test("checks at once on Submit, then 3 s after each reply", async () => {
    const route = scriptedRoute();
    const { time, watches } = watchesWith(route);

    watches.start(PROBLEM, "copied", true);
    await time.advance(0);
    expect(route.requests).toEqual([{ problemId: PROBLEM, since: null, elapsedMs: 0 }]);

    await time.advance(CHECK_EVERY_MS - 1);
    expect(route.requests).toHaveLength(1);
    await time.advance(1);
    expect(route.requests[1]).toEqual({ problemId: PROBLEM, since: SINCE, elapsedMs: CHECK_EVERY_MS });
  });

  test("goes on with nothing on screen, and stops at the verdict", async () => {
    const route = scriptedRoute(WAITING, WAITING, ACCEPTED);
    const { time, watches } = watchesWith(route);

    // Nobody subscribes, as when you've gone to another page of the app.
    watches.start(PROBLEM, "copied", true);
    await time.advance(60_000);

    expect(route.requests).toHaveLength(3);
    expect(watches.get(PROBLEM)).toMatchObject({ phase: "judged", saved: true });
  });

  test("stops ten minutes after the press", async () => {
    const route = scriptedRoute();
    const { time, watches } = watchesWith(route);

    watches.start(PROBLEM, "copied", true);
    await time.advance(STOP_AFTER_MS + 30_000);
    const checks = route.requests.length;
    await time.advance(60_000);

    expect(watches.get(PROBLEM)?.phase).toBe("stopped");
    expect(route.requests).toHaveLength(checks);
  });

  test("waits 6 s after a check that didn't get through, still measuring from the press", async () => {
    const route = scriptedRoute(new TypeError("NetworkError when attempting to fetch resource."));
    const { time, watches } = watchesWith(route);

    watches.start(PROBLEM, "copied", true);
    await time.advance(RETRY_AFTER_MS - 1);
    expect(route.requests).toHaveLength(1);
    await time.advance(1);

    expect(route.requests[1]).toEqual({ problemId: PROBLEM, since: null, elapsedMs: RETRY_AFTER_MS });
    expect(errors).toHaveBeenCalledWith("[watch] a check didn't reach the server:", expect.any(TypeError));
  });

  test("drops a reply meant for a watch a new Submit replaced, and checks the new one", async () => {
    const time = fakeTime();
    const replies: ((reply: WatchReply) => void)[] = [];
    const check = vi.fn<(request: WatchRequest) => Promise<WatchReply>>(
      () => new Promise<WatchReply>((resolve) => replies.push(resolve)),
    );
    const watches = createVerdictWatches({ storage: () => null, check, now: time.now, timers: time.timers });

    watches.start(PROBLEM, "copied", true);
    await time.advance(1_000);
    watches.start(PROBLEM, "copied", true);
    replies[0]?.(ACCEPTED);
    await settle();
    await time.advance(0);

    expect(watches.get(PROBLEM)?.phase).toBe("checking");
    expect(check).toHaveBeenCalledTimes(2);
  });

  test("checks again at once on Check again", async () => {
    const route = scriptedRoute({ ok: false, error: "You're signed out.", retryable: false, since: null });
    const { time, watches } = watchesWith(route);

    watches.start(PROBLEM, "copied", true);
    await time.advance(0);
    expect(watches.get(PROBLEM)?.phase).toBe("failed");

    watches.checkAgain(PROBLEM);
    await time.advance(0);
    expect(route.requests).toHaveLength(2);
  });

  test("checks at once on coming back to the tab, unless a check just started", async () => {
    const route = scriptedRoute();
    const { time, watches } = watchesWith(route);

    watches.start(PROBLEM, "copied", true);
    await time.advance(RETURN_GAP_MS - 1);
    watches.checkSoon();
    await settle();
    expect(route.requests).toHaveLength(1);

    await time.advance(1);
    watches.checkSoon();
    await settle();
    expect(route.requests).toHaveLength(2);
  });
});

describe("a press of Submit with nothing to send", () => {
  test("leaves a watch that is checking alone, with a note", async () => {
    const store = memoryStore();
    const route = scriptedRoute();
    const { time, watches } = watchesWith(route, fakeTime(), { storage: () => store });

    watches.start(PROBLEM, "copied", true);
    await time.advance(0);
    watches.refuse(PROBLEM, "There's no code to submit yet.");

    expect(watches.get(PROBLEM)).toMatchObject({ phase: "checking", notice: "There's no code to submit yet." });
    expect(store.entries.has(`cp-watch:${PROBLEM}`)).toBe(true);
    await time.advance(CHECK_EVERY_MS);
    expect(route.requests).toHaveLength(2);
  });

  test("says why when nothing is being watched", () => {
    const { watches } = watchesWith(scriptedRoute());

    watches.refuse(PROBLEM, "There's no code to submit yet.");

    expect(watches.get(PROBLEM)).toMatchObject({ phase: "refused", error: "There's no code to submit yet." });
  });
});

describe("the watches", () => {
  test("hand back the same object until it changes, and tell subscribers about each change until they leave", () => {
    const { watches } = watchesWith(scriptedRoute());
    const onChange = vi.fn();
    const leave = watches.subscribe(onChange);

    expect(watches.get(PROBLEM)).toBeNull();
    const pressedAt = watches.start(PROBLEM, "copied", true);
    expect(watches.get(PROBLEM)).toBe(watches.get(PROBLEM));
    watches.noteHandoff(PROBLEM, "not_copied", pressedAt);
    leave();
    watches.noteHandoff(PROBLEM, "copied", pressedAt);

    expect(onChange).toHaveBeenCalledTimes(2);
    expect(watches.get(PROBLEM)?.handoff).toBe("copied");
  });

  test("record how the copy went only for the press it belongs to", () => {
    const { watches } = watchesWith(scriptedRoute());

    const pressedAt = watches.start(PROBLEM, "copied", true);
    watches.noteHandoff(PROBLEM, "not_copied", pressedAt - 1);

    expect(watches.get(PROBLEM)?.handoff).toBe("copied");
  });

  test("keep a watch that is checking in the tab's storage, and let it go once judged", async () => {
    const store = memoryStore();
    const route = scriptedRoute(ACCEPTED);
    const { time, watches } = watchesWith(route, fakeTime(), { storage: () => store });

    watches.start(PROBLEM, "copied", true);
    expect(store.entries.has(`cp-watch:${PROBLEM}`)).toBe(true);
    await time.advance(0);

    expect(watches.get(PROBLEM)?.phase).toBe("judged");
    expect(store.entries.has(`cp-watch:${PROBLEM}`)).toBe(false);
  });

  test("pick a checking watch back up after a reload, and check it from the same press", async () => {
    const store = memoryStore();
    const before = watchesWith(scriptedRoute(), fakeTime(), { storage: () => store });
    before.watches.start(PROBLEM, "copied", true);
    await before.time.advance(0);

    const route = scriptedRoute();
    const after = watchesWith(route, fakeTime(PRESS + 60_000), { storage: () => store });
    after.watches.resume(PROBLEM);
    await after.time.advance(0);

    expect(after.watches.get(PROBLEM)?.phase).toBe("checking");
    expect(route.requests).toEqual([{ problemId: PROBLEM, since: SINCE, elapsedMs: 60_000 }]);
  });

  test("let go of a stored watch whose time ran out", () => {
    const store = memoryStore();
    watchesWith(scriptedRoute(), fakeTime(), { storage: () => store }).watches.start(PROBLEM, "copied", true);

    const after = watchesWith(scriptedRoute(), fakeTime(PRESS + STOP_AFTER_MS), { storage: () => store });

    expect(after.watches.get(PROBLEM)).toBeNull();
  });
});
