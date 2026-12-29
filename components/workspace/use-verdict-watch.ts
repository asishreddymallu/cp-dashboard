"use client";

import { useCallback, useEffect, useEffectEvent, useRef, useSyncExternalStore } from "react";
import type { KeyValueStore } from "@/lib/workspace/browser-store";
import { requestSolution } from "@/lib/workspace/solution-request";
import type { Handoff, SentCode, WatchState } from "@/lib/workspace/verdict-watch";
import { requestWatch } from "@/lib/workspace/watch-request";
import { createVerdictWatches } from "@/lib/workspace/watch-store";

/** A check the network leaves hanging ends after this, and counts as one that failed. */
const CHECK_TIMEOUT_MS = 25_000;
/** The solutions route may take its whole 60 s; past this a save counts as one that didn't get through. */
const SAVE_TIMEOUT_MS = 65_000;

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
  save: (request) => requestSolution(request, fetch, AbortSignal.timeout(SAVE_TIMEOUT_MS)),
});

/** Whether a verdict watch is checking in this tab: the contest view holds its own polls meanwhile. */
export function isWatchChecking(): boolean {
  return watches.checking();
}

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
  /** Starts a watch as Submit is pressed, with the code it sent; returns the press, for noteHandoff. */
  start: (handoff: Handoff, tabOpened: boolean, sent: SentCode) => number;
  /** Says why a press of Submit sent nothing, without ending a watch that's checking. */
  refuse: (reason: string) => void;
  /** Records how the copy to the clipboard went, once the browser says. */
  noteHandoff: (handoff: Handoff, pressedAt: number) => void;
  checkAgain: () => void;
  /** Sends an Accepted's code to GitHub again. */
  retrySave: () => void;
}

/**
 * The problem's verdict watch (lib/workspace/watch-store.ts runs the checks):
 * this reads it, picks it up after a reload, and calls onJudged once a
 * verdict arrives, here or while you were on another page, so the page can
 * show the new submission; and again once an Accepted's code is saved, so
 * its GitHub link shows too.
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

  // One refresh per step the page shows: the verdict, then the save's outcome.
  const step =
    watch?.phase === "judged" ? `${watch.pressedAt}${watch.solution?.phase === "done" ? " saved" : ""}` : null;
  const shown = useRef<string | null>(null);
  const showJudged = useEffectEvent(onJudged);
  useEffect(() => {
    if (step === null || shown.current === step) return;
    shown.current = step;
    showJudged();
  }, [step]);

  const start = useCallback(
    (handoff: Handoff, tabOpened: boolean, sent: SentCode) => watches.start(problemId, handoff, tabOpened, sent),
    [problemId],
  );
  const refuse = useCallback((reason: string) => watches.refuse(problemId, reason), [problemId]);
  const noteHandoff = useCallback(
    (handoff: Handoff, pressedAt: number) => watches.noteHandoff(problemId, handoff, pressedAt),
    [problemId],
  );
  const checkAgain = useCallback(() => watches.checkAgain(problemId), [problemId]);
  const retrySave = useCallback(() => watches.retrySave(problemId), [problemId]);

  return { watch, start, refuse, noteHandoff, checkAgain, retrySave };
}
