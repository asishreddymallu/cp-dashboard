"use client";

import { useCallback, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import type { WatchReply } from "@/lib/codeforces/watch-protocol";
import type { KeyValueStore } from "@/lib/workspace/browser-store";
import {
  applyReply,
  checkAgain as checkingAgain,
  isOverdue,
  nextCheckIn,
  refuseSubmit,
  startWatch,
  stopChecking,
  withHandoff,
  type Handoff,
  type WatchState,
} from "@/lib/workspace/verdict-watch";
import { requestWatch } from "@/lib/workspace/watch-request";
import { createVerdictWatches } from "@/lib/workspace/watch-store";

/** Coming back to the tab checks at once, unless the last check started this recently. */
const MIN_GAP_MS = 2_000;

const UNREACHABLE: WatchReply = { ok: false, error: "Couldn't reach the dashboard.", retryable: true, since: null };

/** The tab's session storage, or null where the browser refuses it. */
function sessionStore(): KeyValueStore | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** One set for the page's life, so a watch outlives a visit to another page of the app. */
const watches = createVerdictWatches(sessionStore);

export interface VerdictWatchControls {
  watch: WatchState | null;
  /** Starts a watch as Submit is pressed; returns its start, for noteHandoff. */
  start: (handoff: Handoff, tabOpened: boolean) => number;
  /** Says why Submit sent nothing. */
  refuse: (reason: string) => void;
  /** Records how the copy to the clipboard went, once the browser says, for the watch started at `startedAt`. */
  noteHandoff: (handoff: Handoff, startedAt: number) => void;
  checkAgain: () => void;
}

/**
 * The workspace's verdict watch (lib/workspace/verdict-watch.ts): while a
 * submission is pending it asks the watch route, one check at a time, at the
 * pace nextCheckIn sets, and at once when you come back to the tab. Calls
 * onJudged when the verdict arrives, so the page can show the new submission.
 */
export function useVerdictWatch(problemId: string, onJudged: () => void): VerdictWatchControls {
  const watch = useSyncExternalStore(
    watches.subscribe,
    () => watches.get(problemId),
    () => null,
  );
  // A check out holds back the next; its end lets the next be scheduled.
  const [inFlight, setInFlight] = useState(false);
  const busy = useRef(false);
  const lastCheckAt = useRef(0);

  const check = useEffectEvent(async () => {
    const current = watches.get(problemId);
    if (busy.current || current === null || current.phase !== "checking") return;
    busy.current = true;
    lastCheckAt.current = Date.now();
    setInFlight(true);
    let reply: WatchReply;
    try {
      reply = await requestWatch({ problemId, baseline: current.baseline, since: current.since });
    } catch (error: unknown) {
      console.error("[watch] a check didn't reach the server:", error);
      reply = UNREACHABLE;
    }
    busy.current = false;
    setInFlight(false);
    // A new Submit, or Check again, since it was sent: the reply is for a watch that's gone.
    const latest = watches.get(problemId);
    if (latest === null || latest.checkingSince !== current.checkingSince) return;
    const next = applyReply(latest, reply, Date.now());
    watches.set(problemId, next);
    if (next.phase === "judged" && latest.phase !== "judged") onJudged();
  });

  useEffect(() => {
    if (watch === null || watch.phase !== "checking" || inFlight) return;
    if (isOverdue(watch, Date.now())) {
      watches.set(problemId, stopChecking(watch));
      return;
    }
    const delay = nextCheckIn(watch);
    if (delay === null) return;
    const timer = window.setTimeout(() => void check(), delay);
    return () => window.clearTimeout(timer);
  }, [problemId, watch, inFlight]);

  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastCheckAt.current < MIN_GAP_MS) return;
      void check();
    };
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, []);

  const start = useCallback(
    (handoff: Handoff, tabOpened: boolean) => {
      const startedAt = Date.now();
      watches.set(problemId, startWatch(problemId, startedAt, handoff, tabOpened));
      return startedAt;
    },
    [problemId],
  );

  const refuse = useCallback(
    (reason: string) => watches.set(problemId, refuseSubmit(problemId, Date.now(), reason)),
    [problemId],
  );

  const noteHandoff = useCallback(
    (handoff: Handoff, startedAt: number) => {
      const current = watches.get(problemId);
      if (current !== null && current.checkingSince === startedAt) watches.set(problemId, withHandoff(current, handoff));
    },
    [problemId],
  );

  const checkAgain = useCallback(() => {
    const current = watches.get(problemId);
    if (current !== null) watches.set(problemId, checkingAgain(current, Date.now()));
  }, [problemId]);

  return { watch, start, refuse, noteHandoff, checkAgain };
}
