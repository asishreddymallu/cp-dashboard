"use client";

import { useEffect, useState } from "react";
import { formatSyncedAgo } from "@/lib/today/stats";

/** Often enough for text that counts minutes. */
const TICK_MS = 30_000;

interface LastSyncedProps {
  /** The last complete sync (ISO), or null before the first. */
  lastSyncedAt: string | null;
  /** The server's clock at render, so the first paint matches the HTML. */
  renderedAt: number;
}

/** "Last synced 4 min ago", kept current while the page stays open. */
export function LastSynced({ lastSyncedAt, renderedAt }: LastSyncedProps) {
  const [now, setNow] = useState(renderedAt);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    // Catch up at once: a page from the router cache may have been rendered a while ago.
    const first = setTimeout(tick, 0);
    const every = setInterval(tick, TICK_MS);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }, []);

  return <p className="text-meta text-text-muted">{formatSyncedAgo(lastSyncedAt, now)}</p>;
}
