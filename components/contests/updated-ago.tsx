"use client";

import { timeAgo } from "@/lib/workspace/autosave";
import { useSecondClock } from "./countdown";

interface UpdatedAgoProps {
  /** When the standings were last read (ISO); null before the first read. */
  at: string | null;
  serverNow: number;
  /** Read after the round finished. */
  final: boolean;
  /** Read again 2 days after it ended: nothing reads it after this. */
  settled: boolean;
}

/**
 * "Updated 2 min ago", ticking, so you can tell how fresh the table is. Once
 * read after the system tests it says so, and that it's read once more 2 days
 * after the round (Codeforces can still take participants out of it); after
 * that read, "Final standings".
 */
export function UpdatedAgo({ at, serverNow, final, settled }: UpdatedAgoProps) {
  const now = useSecondClock(serverNow);
  if (at === null) return <span className="text-meta text-text-muted">Not read yet</span>;
  const ago = timeAgo(Math.max(0, now - Date.parse(at)));
  if (settled) return <span className="text-meta text-text-muted">Final standings, read {ago}</span>;
  if (final) {
    return (
      <span className="text-meta text-text-muted">
        Read {ago}, after the system tests · read once more 2 days after the round
      </span>
    );
  }
  return <span className="text-meta text-text-muted">Updated {ago}</span>;
}
