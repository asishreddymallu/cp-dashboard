import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CreditList } from "@/components/money/credit-list";
import { DownloadLink } from "@/components/money/download-link";
import { MoneyEntryButton } from "@/components/money/money-entry-button";
import { CategoryBreakdown, MoneyTiles } from "@/components/money/money-stats";
import { NoteList } from "@/components/money/note-list";
import { SpendList } from "@/components/money/spend-list";
import { Card } from "@/components/ui/card";
import { PRIMARY_BUTTON, SMALL_BUTTON } from "@/components/ui/controls";
import { LoadError } from "@/components/ui/load-error";
import { istDay } from "@/lib/date";
import { formatRupees } from "@/lib/money/amount";
import { entryData } from "@/lib/money/entry";
import { loadLedger } from "@/lib/money/load";
import { FIRST_YEAR } from "@/lib/money/model";
import { monthOf, monthStats, repaidByExpense } from "@/lib/money/stats";
import { dayGroups, monthCredits, monthParam, monthTitle, shiftMonth } from "@/lib/money/views";
import { createClient } from "@/lib/supabase/server";
import { deleteAllowance, deleteCredit, deleteSpend, logSpends, saveAllowance, saveCredit, saveSpend } from "../../money-actions";

export const metadata: Metadata = { title: "Spending" };

type Params = PageProps<"/spending/[month]">;

/** A month (/spending/2027-01): its numbers, its expenses by day, its credits and allowance, and its categories. */
export default function MonthPage({ params, searchParams }: Params) {
  return (
    <Suspense fallback={<MonthSkeleton />}>
      <Month params={params} searchParams={searchParams} />
    </Suspense>
  );
}

/** The ledger, read with the session (RLS), and the month asked for; the clock is read once the request has started. */
async function readMonth({ params, searchParams }: Pick<Params, "params" | "searchParams">) {
  const [{ month: asked }, { untagged }, supabase] = await Promise.all([params, searchParams, createClient()]);
  const today = istDay(Date.now());
  const month = monthParam(asked, monthOf(today));
  if (month === null) notFound();
  return { today, month, untaggedOnly: untagged === "1", ledger: await loadLedger(supabase) };
}

async function Month(props: Pick<Params, "params" | "searchParams">) {
  const { today, month, untaggedOnly, ledger } = await readMonth(props);
  if (!ledger.ok) {
    return (
      <Card title={monthTitle(month)}>
        <LoadError error={`Couldn't read your spending: ${ledger.error}`} />
      </Card>
    );
  }
  const data = ledger.data;
  const stats = monthStats(data, month);
  const all = dayGroups(data.spends, month);
  const untaggedCount = all.reduce((sum, group) => sum + group.spends.filter((spend) => spend.categoryId === null).length, 0);
  const groups = untaggedOnly
    ? all.map((group) => ({ ...group, spends: group.spends.filter((spend) => spend.categoryId === null) })).filter((group) => group.spends.length > 0)
    : all;
  const count = all.reduce((sum, group) => sum + group.spends.length, 0);
  const credits = monthCredits(data.credits, data.spends, month);
  const expenses = Object.fromEntries(data.spends.map((spend) => [spend.id, { remarks: spend.remarks, day: spend.day }]));
  const allowances = data.allowances.filter((row) => monthOf(row.day) === month).toReversed();
  return (
    <>
      <MonthNav month={month} current={monthOf(today)} />
      <MoneyTiles stats={stats} />
      {stats.repaid > 0 ? <p className="-mt-3 text-text-muted">Friends repaid {formatRupees(stats.repaid)} of this month&apos;s expenses: it&apos;s taken off what you spent.</p> : null}

      <Card title="Expenses" meta={<ExpensesMeta month={month} count={count} untagged={untaggedCount} untaggedOnly={untaggedOnly} />}>
        {groups.length === 0 ? (
          <p className="px-5 py-4 text-text-muted">{untaggedOnly ? "Every expense has a category." : `Nothing logged in ${monthTitle(month)}.`}</p>
        ) : (
          <SpendList
            groups={groups}
            categories={data.categories}
            repaid={Object.fromEntries(repaidByExpense(data.credits))}
            today={today}
            actions={{ save: saveSpend, remove: deleteSpend, log: logSpends }}
          />
        )}
      </Card>

      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-[3_1_28rem] flex-col gap-6">
          <Card title="Credits" meta="Money in, and friends' repayments">
            {credits.length === 0 ? (
              <p className="px-5 py-4 text-text-muted">No credits this month.</p>
            ) : (
              <CreditList credits={credits} expenses={expenses} repayable={entryData(data, today).repayable} today={today} actions={{ save: saveCredit, remove: deleteCredit }} />
            )}
            <div className="border-t border-border-subtle px-5 py-3">
              <MoneyEntryButton mode="credit" className={SMALL_BUTTON}>
                Log a credit
              </MoneyEntryButton>
            </div>
          </Card>
          <Card title="Allowance" meta={formatRupees(stats.allowance)}>
            {allowances.length === 0 ? (
              <p className="px-5 py-4 text-text-muted">No allowance logged this month.</p>
            ) : (
              <NoteList rows={allowances} what="Allowance" today={today} actions={{ save: saveAllowance, remove: deleteAllowance }} />
            )}
            <div className="border-t border-border-subtle px-5 py-3">
              <MoneyEntryButton mode="allowance" className={SMALL_BUTTON}>
                Log the allowance
              </MoneyEntryButton>
            </div>
          </Card>
        </div>
        <div className="min-w-0 flex-[2_1_20rem]">
          <Card title="By category" meta="Need and Want, net of repayments">
            <CategoryBreakdown byCategory={stats.byCategory} categories={data.categories} untaggedHref={`/spending/${month}?untagged=1`} />
          </Card>
        </div>
      </div>
    </>
  );
}

/** Back to the year, the months either side (none before Money's first year or after this month), the month's download, and Log spending. */
function MonthNav({ month, current }: { month: string; current: string }) {
  const previous = shiftMonth(month, -1);
  const next = shiftMonth(month, 1);
  const link = "rounded-control px-2 py-1 text-text-muted hover:text-text";
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <nav aria-label="Months" className="flex flex-wrap items-center gap-3">
        <Link href={`/spending?year=${month.slice(0, 4)}`} className={link}>
          ← {month.slice(0, 4)}
        </Link>
        {Number(previous.slice(0, 4)) >= FIRST_YEAR ? (
          <Link href={`/spending/${previous}`} aria-label={`Previous month, ${monthTitle(previous)}`} className={link}>
            ‹
          </Link>
        ) : null}
        <h2 className="text-xl font-semibold">{monthTitle(month)}</h2>
        {next <= current ? (
          <Link href={`/spending/${next}`} aria-label={`Next month, ${monthTitle(next)}`} className={link}>
            ›
          </Link>
        ) : null}
      </nav>
      <div className="flex flex-wrap gap-3">
        <DownloadLink query={`month=${month}`}>Download (.xlsx)</DownloadLink>
        <MoneyEntryButton className={PRIMARY_BUTTON}>Log spending</MoneyEntryButton>
      </div>
    </div>
  );
}

/** "12 expenses · 3 untagged", linking to the untagged filter, or back from it. */
function ExpensesMeta({ month, count, untagged, untaggedOnly }: { month: string; count: number; untagged: number; untaggedOnly: boolean }) {
  if (untaggedOnly) {
    return (
      <Link href={`/spending/${month}`} className="underline underline-offset-2">
        Showing {untagged} untagged · show all {count}
      </Link>
    );
  }
  if (untagged === 0) return <>{`${count} ${count === 1 ? "expense" : "expenses"}`}</>;
  return (
    <Link href={`/spending/${month}?untagged=1`} className="underline underline-offset-2">
      {count} expenses · {untagged} untagged
    </Link>
  );
}

function MonthSkeleton() {
  return (
    <Card title="Expenses">
      <ul aria-hidden className="divide-y divide-border-subtle">
        {[0, 1, 2, 3].map((row) => (
          <li key={row} className="flex items-center gap-4 px-5 py-3.5">
            <span className="h-4 w-20 rounded-kbd bg-surface-active motion-safe:animate-pulse" />
            <span className="h-4 w-48 rounded-kbd bg-surface-active motion-safe:animate-pulse" />
          </li>
        ))}
      </ul>
    </Card>
  );
}
