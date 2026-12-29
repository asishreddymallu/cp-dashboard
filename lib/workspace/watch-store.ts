import type { WatchReply, WatchRequest } from "@/lib/codeforces/watch-protocol";
import type { SolutionReply, SolutionRequest } from "@/lib/solutions/protocol";
import { clearStoredWatch, readStoredWatch, writeStoredWatch, type KeyValueStore } from "./browser-store";
import {
  applyReply,
  applySolutionReply,
  checkAgain,
  isOverdue,
  nextCheckIn,
  refuseOrNote,
  resumableWatch,
  RETRY_AFTER_MS,
  retrySave,
  SAVE_RETRIES,
  saveDelay,
  solutionRequest,
  startSaving,
  startWatch,
  stopChecking,
  wantsSave,
  watchRequest,
  withHandoff,
  worthKeeping,
  type Handoff,
  type SentCode,
  type WatchState,
} from "./verdict-watch";

/** Coming back to the tab checks at once, unless the last check started this recently. */
export const RETURN_GAP_MS = 2_000;

const UNREACHABLE: WatchReply = { ok: false, error: "Couldn't reach the dashboard.", retryable: true, since: null };
const SAVE_UNREACHABLE: SolutionReply = { ok: false, error: "Couldn't reach the dashboard.", retryable: true };

/** One press of Submit on one problem. */
const pressKey = (problemId: string, pressedAt: number) => `${problemId} ${pressedAt}`;

export interface Timers {
  set: (run: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
}

export interface VerdictWatchOptions {
  storage: () => KeyValueStore | null;
  /** One check: the watch route. Rejects when the request doesn't get through. */
  check: (request: WatchRequest) => Promise<WatchReply>;
  /** Saves an Accepted's code: the solutions route. Rejects when the request doesn't get through. */
  save?: (request: SolutionRequest) => Promise<SolutionReply>;
  now?: () => number;
  timers?: Timers;
}

/** The workspace's verdict watches, one per problem, and the checks that move them along. */
export interface VerdictWatches {
  /** The problem's watch: the same object until it changes, as useSyncExternalStore needs. */
  get(problemId: string): WatchState | null;
  subscribe(onChange: () => void): () => void;
  /** Starts a watch as Submit is pressed, with the code it sent, and returns the press, for noteHandoff. */
  start(problemId: string, handoff: Handoff, tabOpened: boolean, sent?: SentCode | null): number;
  /** Says why a press of Submit sent nothing, without ending a watch that's checking. */
  refuse(problemId: string, reason: string): void;
  /** Records how the copy to the clipboard went, for the watch started at `pressedAt`. */
  noteHandoff(problemId: string, handoff: Handoff, pressedAt: number): void;
  checkAgain(problemId: string): void;
  /** Sends an Accepted's code to GitHub again, after a save that didn't get through. */
  retrySave(problemId: string): void;
  /** Picks up a watch the tab kept through a reload, and checks it or saves its code. */
  resume(problemId: string): void;
  /** Checks every running watch at once, unless one just was: for coming back to the tab. */
  checkSoon(): void;
  /** Whether any watch is checking: the contest view holds its polls meanwhile, so the two don't stack up. */
  checking(): boolean;
}

const browserTimers: Timers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/**
 * Watches live outside React, and so do their checks: a watch carries on
 * while you're on another page of the app, and one still checking is kept in
 * the tab's session storage, so a reload picks it up. One check is out per
 * watch at a time, at the pace nextCheckIn sets. Once a watch finds an
 * Accepted, the code Submit sent goes to GitHub (save); the tab keeps the
 * watch until that save has an answer.
 */
export function createVerdictWatches({
  storage,
  check,
  save,
  now = Date.now,
  timers = browserTimers,
}: VerdictWatchOptions): VerdictWatches {
  const watches = new Map<string, WatchState | null>();
  const listeners = new Set<() => void>();
  const scheduled = new Map<string, unknown>();
  const inFlight = new Set<string>();
  const lastCheckAt = new Map<string, number>();
  /** Saves under way, by press (pressKey). */
  const saving = new Set<string>();

  function get(problemId: string): WatchState | null {
    if (!watches.has(problemId)) {
      const store = storage();
      watches.set(problemId, store ? resumableWatch(readStoredWatch(store, problemId), problemId, now()) : null);
    }
    return watches.get(problemId) ?? null;
  }

  function set(problemId: string, watch: WatchState | null): void {
    watches.set(problemId, watch);
    const store = storage();
    if (store && watch !== null && worthKeeping(watch)) writeStoredWatch(store, problemId, watch);
    else if (store) clearStoredWatch(store, problemId);
    for (const listener of [...listeners]) listener();
    schedule(problemId);
    scheduleSave(problemId);
  }

  /**
   * Sends the code the watch owes the server, unless that press's save is
   * already on its way. Saves are per press, so a new Submit's never waits
   * on an older one's.
   */
  function scheduleSave(problemId: string): void {
    const watch = watches.get(problemId) ?? null;
    const request = watch === null ? null : solutionRequest(watch);
    if (save === undefined || watch === null || request === null) return;
    const key = pressKey(problemId, watch.pressedAt);
    if (saving.has(key)) return;
    saving.add(key);
    timers.set(() => {
      void sendSave(problemId, watch.pressedAt, request, save, 0);
    }, saveDelay(watch));
  }

  /**
   * Sends one press's code. The request was taken when the save was
   * scheduled, so a new Submit can't drop it: while the press is still the
   * problem's watch, the answer updates it (and set() schedules any retry);
   * after a new Submit, a save that didn't get through is tried again on its
   * own, a few times, so the code still reaches the server.
   */
  async function sendSave(
    problemId: string,
    pressedAt: number,
    request: SolutionRequest,
    send: (request: SolutionRequest) => Promise<SolutionReply>,
    triesAlone: number,
  ): Promise<void> {
    const key = pressKey(problemId, pressedAt);
    const before = watches.get(problemId) ?? null;
    if (before?.pressedAt === pressedAt && wantsSave(before) && before.solution?.phase !== "saving") {
      set(problemId, startSaving(before));
    }
    let reply: SolutionReply;
    try {
      reply = await send(request);
    } catch (error: unknown) {
      console.error("[watch] saving the solution didn't reach the server:", error);
      reply = SAVE_UNREACHABLE;
    }
    const latest = watches.get(problemId) ?? null;
    if (latest?.pressedAt === pressedAt) {
      saving.delete(key);
      // Checking again since: the answer waits for the verdict's own save.
      if (wantsSave(latest)) set(problemId, applySolutionReply(latest, reply));
      else scheduleSave(problemId);
      return;
    }
    if (!reply.ok && reply.retryable && triesAlone < SAVE_RETRIES) {
      timers.set(() => {
        void sendSave(problemId, pressedAt, request, send, triesAlone + 1);
      }, RETRY_AFTER_MS);
      return;
    }
    saving.delete(key);
  }

  function unschedule(problemId: string): void {
    const timer = scheduled.get(problemId);
    if (timer === undefined) return;
    timers.clear(timer);
    scheduled.delete(problemId);
  }

  /**
   * Sets the watch's next check, counted from its last reply (so a watch
   * picked up after a reload checks at once), unless one is out: its reply
   * sets the next.
   */
  function schedule(problemId: string): void {
    unschedule(problemId);
    const watch = watches.get(problemId) ?? null;
    if (watch === null || inFlight.has(problemId)) return;
    const delay = nextCheckIn(watch);
    if (delay === null) return;
    const wait = watch.checkedAt === null ? delay : Math.max(0, watch.checkedAt + delay - now());
    scheduled.set(
      problemId,
      timers.set(() => {
        scheduled.delete(problemId);
        void run(problemId);
      }, wait),
    );
  }

  async function run(problemId: string): Promise<void> {
    const watch = watches.get(problemId) ?? null;
    if (watch === null || watch.phase !== "checking" || inFlight.has(problemId)) return;
    if (isOverdue(watch, now())) {
      set(problemId, stopChecking(watch));
      return;
    }
    inFlight.add(problemId);
    lastCheckAt.set(problemId, now());
    let reply: WatchReply;
    try {
      reply = await check(watchRequest(watch, now()));
    } catch (error: unknown) {
      console.error("[watch] a check didn't reach the server:", error);
      reply = UNREACHABLE;
    } finally {
      inFlight.delete(problemId);
    }
    const latest = watches.get(problemId) ?? null;
    // A new Submit, or Check again, since it was sent: the reply was for a watch that's gone.
    if (latest === null || latest.pressedAt !== watch.pressedAt || latest.checkingSince !== watch.checkingSince) {
      schedule(problemId);
      return;
    }
    set(problemId, applyReply(latest, reply, now()));
  }

  return {
    get,
    subscribe(onChange) {
      listeners.add(onChange);
      return () => {
        listeners.delete(onChange);
      };
    },
    start(problemId, handoff, tabOpened, sent = null) {
      const pressedAt = now();
      set(problemId, startWatch(problemId, pressedAt, handoff, tabOpened, sent));
      return pressedAt;
    },
    refuse(problemId, reason) {
      set(problemId, refuseOrNote(get(problemId), problemId, now(), reason));
    },
    noteHandoff(problemId, handoff, pressedAt) {
      const current = get(problemId);
      if (current !== null && current.pressedAt === pressedAt) set(problemId, withHandoff(current, handoff));
    },
    checkAgain(problemId) {
      const current = get(problemId);
      if (current !== null) set(problemId, checkAgain(current, now()));
    },
    retrySave(problemId) {
      const current = get(problemId);
      if (current !== null) set(problemId, retrySave(current));
    },
    resume(problemId) {
      get(problemId);
      if (!scheduled.has(problemId) && !inFlight.has(problemId)) schedule(problemId);
      scheduleSave(problemId);
    },
    checking() {
      return [...watches.values()].some((watch) => watch?.phase === "checking");
    },
    checkSoon() {
      for (const [problemId, watch] of watches) {
        if (watch?.phase !== "checking" || inFlight.has(problemId)) continue;
        if (now() - (lastCheckAt.get(problemId) ?? Number.NEGATIVE_INFINITY) < RETURN_GAP_MS) continue;
        unschedule(problemId);
        void run(problemId);
      }
    },
  };
}
