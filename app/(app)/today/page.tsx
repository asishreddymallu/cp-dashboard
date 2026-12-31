import type { Metadata } from "next";
import { io } from "next/cache";
import { cache, Suspense } from "react";
import { ContestBanner } from "@/components/contests/contest-banner";
import { ContestRowsSkeleton, UpcomingCard } from "@/components/contests/contest-list";
import { LivePanel } from "@/components/contests/live-contest";
import { LastRoundCard } from "@/components/contests/past-rounds";
import { PageHeader } from "@/components/page-header";
import { TodayStatTiles, TodayStatTilesSkeleton } from "@/components/today/stat-tiles";
import { SyncStatus, SyncStatusSkeleton } from "@/components/today/sync-status";
import { PicksCard, PicksSkeleton } from "@/components/today/picks-card";
import { UpsolveCard, UpsolveSkeleton } from "@/components/today/upsolve-card";
import { Card } from "@/components/ui/card";
import { assembleView } from "@/lib/contests/live";
import { loadContestCalendar, pickBanner } from "@/lib/contests/load";
import { loadPastRounds, pickLastRound } from "@/lib/contests/rounds";
import { friendsFrom } from "@/lib/contests/standings";
import { createSupabaseContestStore } from "@/lib/contests/store";
import { readCodeforcesAuth, readFriendHandles } from "@/lib/env";
import { loadTodaysPicks } from "@/lib/picks/service";
import { createServerPicksStore } from "@/lib/picks/server";
import { formatDayLabel } from "@/lib/date";
import { createClient } from "@/lib/supabase/server";
import { loadTodayStats } from "@/lib/today/load";
import { loadUpsolveQueue } from "@/lib/upsolve/load";
import { dismissUpsolve, hidePickToday, restorePick, restoreUpsolve, skipPick, syncNow } from "./actions";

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
      <Suspense fallback={null}>
        <Banner />
      </Suspense>
      <Suspense fallback={null}>
        <LastRound />
      </Suspense>
      {/* DESIGN.md: two rows split about 3:2, the upsolve queue beside today's picks, then upcoming rounds. */}
      <div className="flex flex-wrap items-start gap-6">
        <div className="min-w-0 flex-[3_1_30rem]">
          <Suspense fallback={<UpsolveSkeleton />}>
            <Upsolve />
          </Suspense>
        </div>
        <div className="min-w-0 flex-[2_1_20rem]">
          <Suspense fallback={<PicksSkeleton />}>
            <Picks />
          </Suspense>
        </div>
      </div>
      <div className="flex flex-wrap items-start gap-6">
        <div className="min-w-0 flex-[3_1_30rem]">
          <Suspense fallback={<UpcomingSkeleton />}>
            <Upcoming />
          </Suspense>
        </div>
      </div>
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

/** The upsolve queue, read with the session (RLS), and the clock its "3 days ago" counts from. */
const loadUpsolve = cache(async () => {
  const supabase = await createClient();
  const renderedAt = Date.now();
  return { load: await loadUpsolveQueue(supabase), renderedAt };
});

async function Upsolve() {
  const { load, renderedAt } = await loadUpsolve();
  return <UpsolveCard load={load} now={renderedAt} dismiss={dismissUpsolve} restore={restoreUpsolve} />;
}

/**
 * Today's picks: made the first time anyone asks on an India-time day and kept
 * for the rest of it. They read with the session and are written with the
 * secret key; the clock is read once the request has started.
 */
async function readPicks() {
  return loadTodaysPicks({ store: await createServerPicksStore(), now: Date.now });
}

async function Picks() {
  return <PicksCard load={await readPicks()} actions={{ skip: skipPick, hide: hidePickToday, restore: restorePick }} />;
}

/** The contest calendar, read with the session (RLS), and the clock its countdowns start from. */
const loadContests = cache(async () => {
  const supabase = await createClient();
  const renderedAt = Date.now();
  return { load: await loadContestCalendar(supabase, renderedAt), renderedAt };
});

/**
 * The contest banner, or, while a round you're in runs, the live panel in its
 * place (the spec's "Today becomes the contest"); the banner stands in if the
 * round's view can't be read.
 */
async function Banner() {
  const { load, renderedAt } = await loadContests();
  const choice = load.ok ? pickBanner(load.contests, renderedAt) : null;
  if (choice?.kind === "yours") {
    const view = await yourRound(choice.contest.contestId);
    if (view) return <LivePanel initial={view} serverNow={renderedAt} />;
  }
  return choice ? <ContestBanner choice={choice} now={renderedAt} /> : null;
}

async function yourRound(contestId: string) {
  const from = friendsFrom({ keyed: readCodeforcesAuth() !== null, envHandles: readFriendHandles() });
  try {
    return await assembleView(createSupabaseContestStore(await createClient()), contestId, from);
  } catch (error: unknown) {
    console.error(`[today] reading round ${contestId} failed:`, error instanceof Error ? error.message : String(error));
    return null;
  }
}

/** Your newest ended round, read with the session (RLS), and the clock it's judged by. */
async function loadLastRound() {
  const supabase = await createClient();
  // Read after createClient(), so the clock is read in a real request, never while prerendering.
  const renderedAt = Date.now();
  return { load: await loadPastRounds(supabase, renderedAt, 1), renderedAt };
}

/**
 * Your last round, for 3 days after it ends: how it went and the final
 * friends table. Nothing shows when it can't be read (the loader logs why):
 * /contests has the error.
 */
async function LastRound() {
  const { load, renderedAt } = await loadLastRound();
  const round = load.ok ? pickLastRound(load.rounds, renderedAt) : null;
  if (!round) return null;
  const view = await yourRound(round.contestId);
  return <LastRoundCard round={round} standings={view?.standings ?? null} kind={round.kind} now={renderedAt} />;
}

async function Upcoming() {
  const { load, renderedAt } = await loadContests();
  return <UpcomingCard load={load} now={renderedAt} />;
}

function UpcomingSkeleton() {
  return (
    <Card title="Upcoming" meta="Codeforces, next two weeks">
      <ContestRowsSkeleton />
    </Card>
  );
}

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
