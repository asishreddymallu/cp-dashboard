import Link from "next/link";
import { CrossIcon } from "@/components/ui/icons";
import { RatingChip } from "@/components/ui/rating-chip";
import { LANGUAGES } from "@/lib/run/languages";
import { timeAgo } from "@/lib/workspace/autosave";
import type { RecentDraftsLoad } from "@/lib/workspace/load";

/** Rows settle in 30 ms apart (craft rules), at most this many steps. */
const STAGGER_MS = 30;
const STAGGER_STEPS = 10;
const BAR = "rounded-kbd bg-surface-active motion-safe:animate-pulse";
const SKELETON_ROWS = ["w-48", "w-36", "w-56"] as const;

interface DraftsListProps {
  load: RecentDraftsLoad;
  /** The server's clock at render: how long ago each draft was saved. */
  now: number;
}

/**
 * The problems you have drafts for, newest first, each a row that opens the
 * workspace: id, name, rating, and the language and age of the newest draft.
 */
export function DraftsList({ load, now }: DraftsListProps) {
  if (!load.ok) {
    return (
      <p role="alert" className="flex items-start gap-2 px-5 py-4 text-bad">
        <CrossIcon className="mt-0.75 shrink-0" />
        {load.error}
      </p>
    );
  }
  if (load.data.length === 0) {
    return (
      <p className="px-5 py-4 text-text-muted">
        No drafts yet. Open a problem and start typing: your code saves as you go.
      </p>
    );
  }

  return (
    <ul>
      {load.data.map((draft, index) => (
        <li
          key={draft.problemId}
          style={index === 0 ? undefined : { animationDelay: `${Math.min(index, STAGGER_STEPS) * STAGGER_MS}ms` }}
          className="border-b border-border-subtle last:border-b-0 motion-safe:animate-chip-in"
        >
          <Link
            href={`/problems/${draft.problemId}`}
            className="grid grid-cols-[4.75rem_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-5 py-3.5 hover:bg-surface-hover sm:grid-cols-[4.75rem_minmax(0,1fr)_auto_auto]"
          >
            <span className="font-mono whitespace-nowrap text-text-muted">{draft.problemId}</span>
            <span className="truncate">{draft.name ?? <span className="text-text-muted">Not synced yet</span>}</span>
            <span className="justify-self-end">
              {draft.rating === null ? null : <RatingChip rating={draft.rating} />}
            </span>
            <span className="col-span-2 col-start-2 text-meta text-text-muted sm:col-span-1 sm:col-start-auto sm:text-right">
              {LANGUAGES[draft.language].label} · saved {timeAgo(Math.max(0, now - Date.parse(draft.updatedAt)))}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Holds the list's place while the drafts load. */
export function DraftsSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col">
      {SKELETON_ROWS.map((width) => (
        <div key={width} className="flex items-center gap-4 border-b border-border-subtle px-5 py-4 last:border-b-0">
          <span className={`h-3.5 w-14 ${BAR}`} />
          <span className={`h-3.5 ${width} ${BAR}`} />
        </div>
      ))}
    </div>
  );
}
