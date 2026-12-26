import { CrossIcon } from "@/components/ui/icons";
import type { TodayLoad } from "@/lib/today/load";
import { RESOURCE_LABELS, type SyncNowState } from "@/lib/today/sync-now";
import { LastSynced } from "./last-synced";
import { SyncNowButton } from "./sync-now-button";

interface SyncStatusProps {
  load: TodayLoad;
  renderedAt: number;
  /** The Server Action behind Sync now. */
  action: () => Promise<SyncNowState>;
}

/**
 * The part under the Today header: when the data last synced, Sync now, and
 * what went wrong, if anything did. The row sits under the tiles: right-aligned
 * from lg up, where the tiles are on the right, and left below that, where
 * they wrap. The failure reasons start on the page's left edge, like the title.
 */
export function SyncStatus({ load, renderedAt, action }: SyncStatusProps) {
  const problems = load.ok
    ? load.stats.failures.map(({ resource, error }) => `${RESOURCE_LABELS[resource]} didn't sync: ${error}`)
    : [load.error];

  return (
    <section aria-label="Codeforces sync" className="flex flex-col gap-2">
      <SyncNowButton action={action}>
        {load.ok ? <LastSynced lastSyncedAt={load.stats.lastSyncedAt} renderedAt={renderedAt} /> : null}
      </SyncNowButton>
      {problems.length > 0 ? (
        <ul className="flex max-w-xl flex-col gap-1 text-meta text-bad">
          {problems.map((problem) => (
            <li key={problem} className="flex gap-2">
              <CrossIcon className="mt-0.5 shrink-0" />
              <span className="text-pretty">{problem}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/** The row's place while the stats stream in: the "Last synced" line and the button's outline. */
export function SyncStatusSkeleton() {
  return (
    <div aria-hidden className="flex flex-wrap items-center gap-x-4 gap-y-2 lg:justify-end">
      <span className="h-3.5 w-36 rounded-kbd bg-surface-active motion-safe:animate-pulse" />
      <span className="h-10 w-28 rounded-control border border-border-strong" />
    </div>
  );
}
