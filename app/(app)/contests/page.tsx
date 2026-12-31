import type { Metadata } from "next";
import { Suspense } from "react";
import { ContestRows, ContestRowsSkeleton } from "@/components/contests/contest-list";
import { LoadError } from "@/components/ui/load-error";
import { RecentRoundsCard } from "@/components/contests/past-rounds";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { contestState } from "@/lib/contests/format";
import { loadContestCalendar } from "@/lib/contests/load";
import { loadPastRounds } from "@/lib/contests/rounds";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Contests" };

/**
 * Codeforces rounds: what's running now, every round in the next two weeks
 * with its start, rules and Register link, and your recent rounds. AtCoder
 * and LeetCode contests come in version 2 (docs/SPEC.md).
 */
export default function ContestsPage() {
  return (
    <>
      <PageHeader title="Contests" meta="Codeforces" />
      <Suspense
        fallback={
          <Card title="Upcoming" meta="Next two weeks">
            <ContestRowsSkeleton />
          </Card>
        }
      >
        <Calendar />
      </Suspense>
      <Suspense
        fallback={
          <Card title="Your recent rounds" meta="Codeforces">
            <ContestRowsSkeleton />
          </Card>
        }
      >
        <RecentRounds />
      </Suspense>
    </>
  );
}

async function readRecentRounds() {
  const supabase = await createClient();
  // Read after createClient(), so the clock is read in a real request, never while prerendering.
  const now = Date.now();
  return { load: await loadPastRounds(supabase, now), now };
}

async function RecentRounds() {
  const { load, now } = await readRecentRounds();
  return <RecentRoundsCard load={load} now={now} />;
}

async function readCalendar() {
  const supabase = await createClient();
  // Read after createClient(), so the clock is read in a real request, never while prerendering.
  const now = Date.now();
  return { load: await loadContestCalendar(supabase, now), now };
}

async function Calendar() {
  const { load, now } = await readCalendar();
  if (!load.ok) {
    return (
      <Card title="Upcoming" meta="Next two weeks">
        <LoadError error={load.error} />
      </Card>
    );
  }
  const running = load.contests.filter((contest) => contestState(contest, now) === "running");
  const upcoming = load.contests.filter((contest) => contestState(contest, now) === "upcoming");
  return (
    <>
      {running.length > 0 ? (
        <Card title="Running now">
          <ContestRows contests={running} now={now} />
        </Card>
      ) : null}
      <Card title="Upcoming" meta="Next two weeks">
        {upcoming.length === 0 ? (
          <p className="px-5 py-4 text-text-muted">No Codeforces rounds in the next two weeks.</p>
        ) : (
          <ContestRows contests={upcoming} now={now} />
        )}
      </Card>
    </>
  );
}
