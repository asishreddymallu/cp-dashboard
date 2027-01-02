import type { Metadata } from "next";
import { io } from "next/cache";
import { cache, Suspense } from "react";
import { ContestBanner } from "@/components/contests/contest-banner";
import { ContestRowsSkeleton, UpcomingCard } from "@/components/contests/contest-list";
import { LivePanel } from "@/components/contests/live-contest";
import { LastRoundCard } from "@/components/contests/past-rounds";
import { PageHeader } from "@/components/page-header";
import { DueSoonCard } from "@/components/planner/due-soon-card";
import { TodayStatTiles, TodayStatTilesSkeleton } from "@/components/today/stat-tiles";
import { SyncStatus, SyncStatusSkeleton } from "@/components/today/sync-status";
import { PicksCard, PicksSkeleton } from "@/components/today/picks-card";
import { UpsolveCard, UpsolveSkeleton } from "@/components/today/upsolve-card";
import { TodayWorkoutCard } from "@/components/fitness/today-workout-card";
import { TodayMealsCard } from "@/components/food/today-meals-card";
import { TodayInvestmentsCard } from "@/components/money/today-investments-card";
import { TodaySpendingCard } from "@/components/money/today-spending-card";
import { Card } from "@/components/ui/card";
import { LoadError } from "@/components/ui/load-error";
import { loadSessions, loadSplit } from "@/lib/fitness/load";
import { dayView } from "@/lib/fitness/today";
import { loadDayChecks, loadFoodPlan } from "@/lib/food/load";
import { loadPortfolio } from "@/lib/money/invest/load";
import { investmentsOf } from "@/lib/money/invest/views";
import { loadLedger } from "@/lib/money/load";
import { monthOf, monthStats } from "@/lib/money/stats";
import { assembleView } from "@/lib/contests/live";
import { loadContestCalendar, pickBanner } from "@/lib/contests/load";
import { loadPastRounds, pickLastRound } from "@/lib/contests/rounds";
import { friendsFrom } from "@/lib/contests/standings";
import { createSupabaseContestStore } from "@/lib/contests/store";
import { readCodeforcesAuth, readFriendHandles } from "@/lib/env";
import { loadPlannerContests } from "@/lib/planner/contests-load";
import { loadCourses, loadDueSoonTasks } from "@/lib/planner/load";
import { loadTodaysPicks } from "@/lib/picks/service";
import { createServerPicksStore } from "@/lib/picks/server";
import { formatDayLabel, istDay } from "@/lib/date";
import { createClient } from "@/lib/supabase/server";
import { loadTodayStats } from "@/lib/today/load";
import { loadUpsolveQueue } from "@/lib/upsolve/load";
import { checkMeal, tickTarget } from "../food-actions";
import { setContestDecision, setTaskStatus } from "../planner-actions";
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
        {/* Due soon sits top-right, above the picks: a missed deadline costs more than a missed pick. */}
        <div className="flex min-w-0 flex-[2_1_20rem] flex-col gap-6">
          <Suspense fallback={<DueSoonSkeleton />}>
            <DueSoon />
          </Suspense>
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
        {/* Fitness, Food and Money beside the upcoming rounds: today's workout, today's meals, spending, then investments. */}
        <div className="flex min-w-0 flex-[2_1_20rem] flex-col gap-6">
          <Suspense fallback={<SmallCardSkeleton title="Today's workout" />}>
            <Workout />
          </Suspense>
          <Suspense fallback={<SmallCardSkeleton title="Meals" />}>
            <Meals />
          </Suspense>
          <Suspense fallback={<SmallCardSkeleton title="Spending" />}>
            <Spending />
          </Suspense>
          <Suspense fallback={<SmallCardSkeleton title="Investments" />}>
            <InvestmentsToday />
          </Suspense>
        </div>
      </div>
    </>
  );
}

/**
 * Today's workout: the split and today's sessions, read with the session
 * (RLS), on today's India-time date, read once the request has started.
 */
async function readWorkout() {
  const supabase = await createClient();
  const day = istDay(Date.now());
  const [split, sessions] = await Promise.all([loadSplit(supabase), loadSessions(supabase, day, day)]);
  if (!split.ok || !sessions.ok) return { ok: false as const, error: !split.ok ? split.error : !sessions.ok ? sessions.error : "" };
  return { ok: true as const, day, view: dayView(day, split.data, sessions.data) };
}

async function Workout() {
  const read = await readWorkout();
  if (!read.ok) {
    return (
      <Card title="Today's workout">
        <LoadError error={`Couldn't read your workouts: ${read.error}`} />
      </Card>
    );
  }
  return <TodayWorkoutCard day={read.day} view={read.view} />;
}

/** Today's meal plan and checks, read with the session (RLS), on today's India-time date. */
async function readMeals() {
  const supabase = await createClient();
  const day = istDay(Date.now());
  const [plan, checks] = await Promise.all([loadFoodPlan(supabase), loadDayChecks(supabase, day)]);
  if (!plan.ok || !checks.ok) return { ok: false as const, error: !plan.ok ? plan.error : !checks.ok ? checks.error : "" };
  return { ok: true as const, day, plan: plan.data, checks: checks.data };
}

async function Meals() {
  const read = await readMeals();
  if (!read.ok) {
    return (
      <Card title="Meals">
        <LoadError error={`Couldn't read your meals: ${read.error}`} />
      </Card>
    );
  }
  return <TodayMealsCard day={read.day} plan={read.plan} checks={read.checks} actions={{ checkMeal, tickTarget }} />;
}

/** The ledger, read with the session (RLS), and today's India-time date. */
async function readSpending() {
  const supabase = await createClient();
  const day = istDay(Date.now());
  return { day, ledger: await loadLedger(supabase) };
}

/** This month's spending and today's expenses. */
async function Spending() {
  const { day, ledger } = await readSpending();
  if (!ledger.ok) {
    return (
      <Card title="Spending">
        <LoadError error={`Couldn't read your spending: ${ledger.error}`} />
      </Card>
    );
  }
  const today = ledger.data.spends.filter((spend) => spend.day === day);
  return <TodaySpendingCard month={monthStats(ledger.data, monthOf(day))} today={today} />;
}

/** The portfolio, read with the session (RLS), and the clock, read once the request has started. */
async function readInvestments() {
  const supabase = await createClient();
  const now = Date.now();
  return { now, portfolio: await loadPortfolio(supabase) };
}

/** The portfolio's value and the day's change. */
async function InvestmentsToday() {
  const { now, portfolio } = await readInvestments();
  if (!portfolio.ok) {
    return (
      <Card title="Investments">
        <LoadError error={`Couldn't read your investments: ${portfolio.error}`} />
      </Card>
    );
  }
  const { holdings, summary } = investmentsOf(portfolio.data, now);
  return <TodayInvestmentsCard summary={summary} state={portfolio.data.state} held={holdings.length} now={now} />;
}

function SmallCardSkeleton({ title }: { title: string }) {
  return (
    <Card title={title}>
      <ul aria-hidden className="divide-y divide-border-subtle">
        {[0, 1].map((row) => (
          <li key={row} className="flex items-center gap-3 px-5 py-3.5">
            <span className="h-4 w-40 rounded-kbd bg-surface-active motion-safe:animate-pulse" />
          </li>
        ))}
      </ul>
    </Card>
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

/**
 * The Planner's Due soon: open tasks overdue or due within 7 days, and the
 * courses to name them, read with the session (RLS), and the clock it goes by.
 */
async function loadDueSoon() {
  const supabase = await createClient();
  const renderedAt = Date.now();
  const [load, courses, contests] = await Promise.all([
    loadDueSoonTasks(supabase, renderedAt),
    loadCourses(supabase),
    loadPlannerContests(supabase, renderedAt),
  ]);
  // The rounds are extra here: without them, Due soon still shows the tasks.
  if (!contests.ok) console.error("[planner] Due soon couldn't read the contests:", contests.error);
  return { load, courses: courses.ok ? courses.courses : [], contests: contests.ok ? contests.contests : [], renderedAt };
}

async function DueSoon() {
  const { load, courses, contests, renderedAt } = await loadDueSoon();
  return (
    <DueSoonCard
      load={load}
      courses={courses}
      now={renderedAt}
      setStatus={setTaskStatus}
      contests={{ list: contests, decide: setContestDecision }}
    />
  );
}

function DueSoonSkeleton() {
  return (
    <Card title="Due soon" meta="Next 7 days">
      <ul aria-hidden className="divide-y divide-border-subtle">
        {[0, 1, 2].map((row) => (
          <li key={row} className="flex items-center gap-3 px-5 py-3.5">
            <span className="size-4 rounded-kbd bg-surface-active motion-safe:animate-pulse" />
            <span className="h-4 w-40 rounded-kbd bg-surface-active motion-safe:animate-pulse" />
          </li>
        ))}
      </ul>
    </Card>
  );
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
