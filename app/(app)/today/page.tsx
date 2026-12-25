import type { Metadata } from "next";
import { io } from "next/cache";
import { Suspense } from "react";
import { PagePlaceholder } from "@/components/page-placeholder";
import { formatDayLabel } from "@/lib/date";

export const metadata: Metadata = { title: "Today" };

export default function TodayPage() {
  return (
    <PagePlaceholder
      title="Today"
      meta={
        <Suspense fallback={<DateSkeleton />}>
          <TodayDate />
        </Suspense>
      }
      comingIn="Contests, upsolve queue and daily picks arrive in milestones 6 to 8."
    />
  );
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
