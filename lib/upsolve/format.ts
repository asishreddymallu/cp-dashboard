import type { UpsolveItem } from "./load";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const WEEK_DAYS = 7;
/** From two weeks on, "N weeks ago" reads better than a count of days. */
const WEEKS_FROM_DAYS = 14;

/** How Codeforces' verdicts read in a sentence, for a problem tried once. */
const VERDICT_WORDS: Readonly<Record<string, string>> = {
  WRONG_ANSWER: "wrong answer",
  TIME_LIMIT_EXCEEDED: "time limit exceeded",
  MEMORY_LIMIT_EXCEEDED: "memory limit exceeded",
  RUNTIME_ERROR: "runtime error",
  IDLENESS_LIMIT_EXCEEDED: "idleness limit exceeded",
  PRESENTATION_ERROR: "presentation error",
  CHALLENGED: "hacked",
  CRASHED: "judge crashed",
  PARTIAL: "partial score",
};

/**
 * A queue row's second line: when it was last tried, then how many wrong
 * attempts, or for a single one what went wrong, as in the Today mockup
 * ("3 days ago · 2 wrong attempts", "1 week ago · time limit exceeded").
 */
export function upsolveDetail(item: Pick<UpsolveItem, "wrongAttempts" | "lastVerdict" | "lastAttemptAt">, now: number): string {
  const what =
    item.wrongAttempts === 1
      ? (VERDICT_WORDS[item.lastVerdict] ?? "rejected")
      : `${item.wrongAttempts} wrong attempts`;
  return `${attemptedAgo(Math.max(0, now - Date.parse(item.lastAttemptAt)))} · ${what}`;
}

/** "just now", "5 h ago", "yesterday", "3 days ago", "2 weeks ago". */
export function attemptedAgo(ms: number): string {
  if (ms < HOUR_MS) return "just now";
  if (ms < DAY_MS) return `${Math.floor(ms / HOUR_MS)} h ago`;
  const days = Math.floor(ms / DAY_MS);
  if (days === 1) return "yesterday";
  if (days < WEEKS_FROM_DAYS) return `${days} days ago`;
  return `${Math.floor(days / WEEK_DAYS)} weeks ago`;
}
