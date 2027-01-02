import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DownloadLink } from "@/components/money/download-link";
import { MoneyEntryButton } from "@/components/money/money-entry-button";
import { CategoryBreakdown, MoneyTiles, MonthGrid } from "@/components/money/money-stats";
import { Card } from "@/components/ui/card";
import { PRIMARY_BUTTON } from "@/components/ui/controls";
import { LoadError } from "@/components/ui/load-error";
import { istDay } from "@/lib/date";
import { loadLedger } from "@/lib/money/load";
import { FIRST_YEAR } from "@/lib/money/model";
import { monthOf, yearStats } from "@/lib/money/stats";
import { yearParam } from "@/lib/money/views";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Spending" };

/** The year (?year=, this year by default): its twelve months as cards, and the year's numbers. */
export default function SpendingPage({ searchParams }: PageProps<"/spending">) {
  return (
    <Suspense fallback={<YearSkeleton />}>
      <Year searchParams={searchParams} />
    </Suspense>
  );
}

/** The ledger, read with the session (RLS), and the year asked for; the clock is read once the request has started. */
async function readYear(searchParams: PageProps<"/spending">["searchParams"]) {
  const [{ year: asked }, supabase] = await Promise.all([searchParams, createClient()]);
  const today = istDay(Date.now());
  const current = Number(today.slice(0, 4));
  return { today, current, year: yearParam(asked, current), ledger: await loadLedger(supabase) };
}

async function Year({ searchParams }: { searchParams: PageProps<"/spending">["searchParams"] }) {
  const { today, current, year, ledger } = await readYear(searchParams);
  if (!ledger.ok) {
    return (
      <Card title="Spending">
        <LoadError error={`Couldn't read your spending: ${ledger.error}`} />
      </Card>
    );
  }
  const stats = yearStats(ledger.data, year);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <nav aria-label="Years" className="flex items-center gap-3">
          {year > FIRST_YEAR ? (
            <Link href={`/spending?year=${year - 1}`} className="rounded-control px-2 py-1 font-mono text-text-muted hover:text-text">
              ‹ {year - 1}
            </Link>
          ) : null}
          <h2 className="font-mono text-xl font-semibold">{year}</h2>
          {year < current ? (
            <Link href={`/spending?year=${year + 1}`} className="rounded-control px-2 py-1 font-mono text-text-muted hover:text-text">
              {year + 1} ›
            </Link>
          ) : null}
        </nav>
        <div className="flex flex-wrap gap-3">
          <DownloadLink query={`year=${year}`}>Download {year} (.xlsx)</DownloadLink>
          <DownloadLink query="all=1">Download everything</DownloadLink>
          <MoneyEntryButton className={PRIMARY_BUTTON}>
            Log spending
            <kbd aria-hidden className="ml-2 hidden rounded-kbd border border-accent-ink/30 px-1.5 font-mono text-xs md:inline">
              M
            </kbd>
          </MoneyEntryButton>
        </div>
      </div>
      <MoneyTiles stats={stats.total} />
      <Card title="Months" meta="Nothing carries forward: each month's left is its own">
        <div className="p-4">
          <MonthGrid months={stats.months} current={monthOf(today)} />
        </div>
      </Card>
      <Card title="By category" meta={`Need and Want in ${year}, net of repayments`}>
        <CategoryBreakdown byCategory={stats.total.byCategory} categories={ledger.data.categories} />
      </Card>
    </>
  );
}

function YearSkeleton() {
  return (
    <Card title="Months">
      <div aria-hidden className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 12 }, (_, index) => (
          <span key={index} className="h-20 rounded-card bg-surface-active motion-safe:animate-pulse" />
        ))}
      </div>
    </Card>
  );
}
