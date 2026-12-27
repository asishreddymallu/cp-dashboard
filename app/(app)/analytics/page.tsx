import type { Metadata } from "next";
import { cache, Suspense } from "react";
import {
  ActivityBody,
  ActivitySkeleton,
  RatingHistoryBody,
  RatingHistorySkeleton,
  SolvedByRatingBody,
  SolvedByRatingSkeleton,
  TagGridBody,
  TagGridSkeleton,
} from "@/components/analytics/analytics-cards";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { loadActivity, loadRatingHistory, loadSolvedByRating, loadTagGrid } from "@/lib/analytics/load";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Analytics" };

/**
 * Four cards, each streaming in behind its own skeleton, so a slow or failed
 * read holds up only its own card. The card frames and titles are in the
 * static shell.
 */
export default function AnalyticsPage() {
  return (
    <>
      <PageHeader title="Analytics" meta="Codeforces" />
      <Card title="Rating history" meta="After each rated contest">
        <Suspense fallback={<RatingHistorySkeleton />}>
          <RatingHistorySection />
        </Suspense>
      </Card>
      <Card title="Tags by rating" meta="Rated problems you've tried">
        <Suspense fallback={<TagGridSkeleton />}>
          <TagGridSection />
        </Suspense>
      </Card>
      <Card title="Solved by rating" meta="Distinct problems">
        <Suspense fallback={<SolvedByRatingSkeleton />}>
          <SolvedByRatingSection />
        </Suspense>
      </Card>
      <Card title="Activity" meta="Accepted per day, India time">
        <Suspense fallback={<ActivitySkeleton />}>
          <ActivitySection />
        </Suspense>
      </Card>
    </>
  );
}

/** One Supabase client for the four cards' reads. createClient() waits for a real request. */
const supabaseForRequest = cache(createClient);

async function readActivity() {
  const supabase = await supabaseForRequest();
  // Read after createClient(), so the clock is read in a real request, never while prerendering.
  return loadActivity(supabase, Date.now());
}

async function RatingHistorySection() {
  return <RatingHistoryBody load={await loadRatingHistory(await supabaseForRequest())} />;
}

async function TagGridSection() {
  return <TagGridBody load={await loadTagGrid(await supabaseForRequest())} order={1} />;
}

async function SolvedByRatingSection() {
  return <SolvedByRatingBody load={await loadSolvedByRating(await supabaseForRequest())} order={2} />;
}

async function ActivitySection() {
  return <ActivityBody load={await readActivity()} order={3} />;
}
