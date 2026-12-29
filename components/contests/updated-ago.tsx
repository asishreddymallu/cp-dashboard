"use client";

import { timeAgo } from "@/lib/workspace/autosave";
import { useSecondClock } from "./countdown";

interface UpdatedAgoProps {
  /** When the standings were last read (ISO); null before the first read. */
  at: string | null;
  serverNow: number;
  final: boolean;
}

/** "Updated 2 min ago", ticking, so you can tell how fresh the table is; "Final standings" once it can't change. */
export function UpdatedAgo({ at, serverNow, final }: UpdatedAgoProps) {
  const now = useSecondClock(serverNow);
  if (at === null) return <span className="text-meta text-text-muted">Not read yet</span>;
  const ago = timeAgo(Math.max(0, now - Date.parse(at)));
  return <span className="text-meta text-text-muted">{final ? `Final standings, read ${ago}` : `Updated ${ago}`}</span>;
}
