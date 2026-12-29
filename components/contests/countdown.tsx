"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { formatCountdown } from "@/lib/contests/format";

const SECOND_MS = 1_000;

/** One clock for every countdown on the page, ticking once a second while any is shown. */
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function subscribe(onTick: () => void): () => void {
  listeners.add(onTick);
  timer ??= setInterval(() => {
    for (const listener of [...listeners]) listener();
  }, SECOND_MS);
  return () => {
    listeners.delete(onTick);
    if (listeners.size === 0 && timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };
}

/** Now, to the second: the same value for a whole second, as useSyncExternalStore needs. */
function currentSecond(): number {
  return Math.floor(Date.now() / SECOND_MS) * SECOND_MS;
}

/**
 * The time, ticking each second. `serverNow` is what the server rendered with:
 * hydration uses it, so the server's HTML and the page agree.
 */
export function useSecondClock(serverNow: number): number {
  return useSyncExternalStore(subscribe, currentSecond, () => Math.floor(serverNow / SECOND_MS) * SECOND_MS);
}

interface CountdownProps {
  /** Epoch ms it counts down to. */
  to: number;
  /** The server's clock at render (epoch ms). */
  serverNow: number;
  /** Re-reads the page when it reaches zero: a round starting or ending changes what the page shows. */
  refreshAtZero?: boolean;
  className?: string;
}

/**
 * "01:42:10", ticking. A timer, so screen readers don't read every second
 * (role timer is polite and silent by default).
 */
export function Countdown({ to, serverNow, refreshAtZero = false, className }: CountdownProps) {
  const now = useSecondClock(serverNow);
  const router = useRouter();
  const refreshed = useRef(false);
  const reached = now >= to;

  useEffect(() => {
    if (!refreshAtZero || !reached || refreshed.current) return;
    refreshed.current = true;
    router.refresh();
  }, [refreshAtZero, reached, router]);

  return (
    <span role="timer" className={className ? `font-mono tabular-nums ${className}` : "font-mono tabular-nums"}>
      {formatCountdown(to - now)}
    </span>
  );
}
