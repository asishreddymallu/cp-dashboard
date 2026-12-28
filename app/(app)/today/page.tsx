import type { Metadata } from "next";
import { io } from "next/cache";
import { cache, Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { TodayStatTiles, TodayStatTilesSkeleton } from "@/components/today/stat-tiles";
import { SyncStatus, SyncStatusSkeleton } from "@/components/today/sync-status";
import { Card } from "@/components/ui/card";
import { formatDayLabel } from "@/lib/date";
import { createClient } from "@/lib/supabase/server";
import { loadTodayStats } from "@/lib/today/load";
import { syncNow } from "./actions";

export const metadata: Metadata = { title: "Today" };

/** Sync now runs the whole Codeforces sync in this page's Server Action. */
export const maxDuration = 60;

export default function TodayPage() {
  return (
    <>
      <PageHeader
        title="Today"
        meta={
          <Suspense fallback={<DateSkeleton />}>
            <TodayDate />
          </Suspense>
        }
        aside={
          <Suspense fallback={<TodayStatTilesSkeleton />}>
            <Stats />
          </Suspense>
        }
      />
      <Suspense fallback={<SyncStatusSkeleton />}>
        <Sync />
      </Suspense>
      <Card title="Not built yet">
        <p className="px-5 py-4 text-text-soft">
          The upsolve queue arrives in milestone 6b, contests in 7 and daily picks in 8.
        </p>
      </Card>
    </>
  );
}

/**
 * The stats, read once per request for both the tiles and the sync row.
 * createClient() waits for a real request (io()), so the clock is read only then.
 */
const loadStats = cache(async () => {
  const supabase = await createClient();
  const renderedAt = Date.now();
  return { load: await loadTodayStats(supabase, renderedAt), renderedAt };
});

async function Stats() {
  const { load } = await loadStats();
  return <TodayStatTiles stats={load.ok ? load.stats : null} />;
}

async function Sync() {
  const { load, renderedAt } = await loadStats();
  return <SyncStatus load={load} renderedAt={renderedAt} action={syncNow} />;
}

/**
 * Today's date in India time. io() waits for a real request, so the clock is
 * never read while prerendering and no date gets baked into the static shell.
 */
async function TodayDate() {
  await io();
  return formatDayLabel(new Date());
}

function DateSkeleton() {
  return (
    <span
      aria-hidden
      className="inline-block h-3.5 w-40 rounded-kbd bg-surface-active align-middle motion-safe:animate-pulse"
    />
  );
}
