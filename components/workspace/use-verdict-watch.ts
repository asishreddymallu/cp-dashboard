"use client";

import { useCallback, useEffect, useEffectEvent, useRef, useSyncExternalStore } from "react";
import type { KeyValueStore } from "@/lib/workspace/browser-store";
import type { Handoff, WatchState } from "@/lib/workspace/verdict-watch";
import { requestWatch } from "@/lib/workspace/watch-request";
import { createVerdictWatches } from "@/lib/workspace/watch-store";

/** A check the network leaves hanging ends after this, and counts as one that failed. */
const CHECK_TIMEOUT_MS = 25_000;

/** The tab's session storage, or null where the browser refuses it. */
function sessionStore(): KeyValueStore | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** One set of watches, and their checks, for the page's life: they go on while you're on other pages of the app. */
const watches = createVerdictWatches({
  storage: sessionStore,
  check: (request) => requestWatch(request, fetch, AbortSignal.timeout(CHECK_TIMEOUT_MS)),
});

let listening = false;

/** Coming back to the tab checks the running watches at once (checkSoon keeps them spaced out). */
function listenForReturns(): void {
  if (listening) return;
  listening = true;
  const onReturn = () => {
    if (document.visibilityState === "visible") watches.checkSoon();
  };
  window.addEventListener("focus", onReturn);
  document.addEventListener("visibilitychange", onReturn);
}

export interface VerdictWatchControls {
  watch: WatchState | null;
  /** Starts a watch as Submit is pressed; returns the press, for noteHandoff. */
  start: (handoff: Handoff, tabOpened: boolean) => number;
  /** Says why a press of Submit sent nothing, without ending a watch that's checking. */
  refuse: (reason: string) => void;
  /** Records how the copy to the clipboard went, once the browser says. */
  noteHandoff: (handoff: Handoff, pressedAt: number) => void;
  checkAgain: () => void;
}

/**
 * The problem's verdict watch (lib/workspace/watch-store.ts runs the checks):
 * this reads it, picks it up after a reload, and calls onJudged once a
 * verdict arrives, here or while you were on another page, so the page can
 * show the new submission.
 */
export function useVerdictWatch(problemId: string, onJudged: () => void): VerdictWatchControls {
  const watch = useSyncExternalStore(
    watches.subscribe,
    () => watches.get(problemId),
    () => null,
  );

  useEffect(() => {
    listenForReturns();
    watches.resume(problemId);
  }, [problemId]);

  const judgedPress = watch?.phase === "judged" ? watch.pressedAt : null;
  const shown = useRef<number | null>(null);
  const showJudged = useEffectEvent(onJudged);
  useEffect(() => {
    if (judgedPress === null || shown.current === judgedPress) return;
    shown.current = judgedPress;
    showJudged();
  }, [judgedPress]);

  const start = useCallback(
    (handoff: Handoff, tabOpened: boolean) => watches.start(problemId, handoff, tabOpened),
    [problemId],
  );
  const refuse = useCallback((reason: string) => watches.refuse(problemId, reason), [problemId]);
  const noteHandoff = useCallback(
    (handoff: Handoff, pressedAt: number) => watches.noteHandoff(problemId, handoff, pressedAt),
    [problemId],
  );
  const checkAgain = useCallback(() => watches.checkAgain(problemId), [problemId]);

  return { watch, start, refuse, noteHandoff, checkAgain };
}
