"use client";

import { useEffect, useRef, useState } from "react";
import { isWatchChecking } from "@/components/workspace/use-verdict-watch";
import { firstPollIn, pollWait } from "@/lib/contests/polling";
import type { LiveView } from "@/lib/contests/live-protocol";
import { requestLive } from "@/lib/contests/live-request";

/** A poll the network leaves hanging ends after this, and counts as one that failed. */
const POLL_TIMEOUT_MS = 65_000;

export interface LiveViewState {
  view: LiveView;
  /** Why the last poll failed, while it's the latest word. */
  error: string | null;
  /** A poll is under way, or the first read is still due: the page says it's reading rather than that nothing's there. */
  reading: boolean;
}

/**
 * The contest view, kept up to date: a poll just after the round starts
 * (for a view opened before it), at once for a running round you aren't in
 * yet, then every 30 s while it runs and the tab is visible, every 60 s after
 * its end until the system tests are done, held while a verdict watch is
 * checking (it covers your submission meanwhile). The friends' standings come
 * with a poll at most every 5 minutes (the server's rule). A finished round
 * you were in gets one read when the view opens, if its problems or final
 * table aren't there yet. `serverNow` is the clock the page was rendered at.
 */
export function useLiveView(initial: LiveView, serverNow: number): LiveViewState {
  const [state, setState] = useState<Pick<LiveViewState, "view" | "error">>({ view: initial, error: null });
  const [reading, setReading] = useState(() => firstPollIn(initial, serverNow) === 0);
  const latest = useRef(initial);
  useEffect(() => {
    latest.current = state.view;
  }, [state.view]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;
    // A first read the view is owed at once stays owed until a poll really goes out.
    let readOwed = firstPollIn(latest.current, Date.now()) === 0;

    async function poll() {
      timer = null;
      if (stopped) return;
      const view = latest.current;
      const visible = document.visibilityState === "visible";
      if (visible && !isWatchChecking()) {
        readOwed = false;
        setReading(true);
        try {
          const reply = await requestLive(view.contestId, fetch, AbortSignal.timeout(POLL_TIMEOUT_MS));
          if (stopped) return;
          setState(reply.ok ? { view: reply.view, error: null } : { view, error: reply.error });
          if (reply.ok) latest.current = reply.view;
        } catch {
          if (!stopped) setState({ view, error: "Couldn't reach the dashboard." });
        } finally {
          if (!stopped) setReading(false);
        }
      }
      schedule(pollWait(latest.current, Date.now(), readOwed));
    }

    function schedule(wait: number | null) {
      if (wait !== null && !stopped) timer = setTimeout(() => void poll(), wait);
    }

    // Coming back to the tab polls at once, so the view catches up.
    const onVisible = () => {
      if (document.visibilityState !== "visible" || timer === null) return;
      clearTimeout(timer);
      void poll();
    };
    document.addEventListener("visibilitychange", onVisible);
    schedule(firstPollIn(latest.current, Date.now()));
    return () => {
      stopped = true;
      if (timer !== null) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [initial.contestId]);

  return { ...state, reading };
}

