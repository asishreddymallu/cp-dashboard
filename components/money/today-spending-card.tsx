import Link from "next/link";
import { Card } from "@/components/ui/card";
import { SMALL_BUTTON } from "@/components/ui/controls";
import { WarnIcon } from "@/components/ui/icons";
import { MONTHS } from "@/lib/date";
import { formatRupees } from "@/lib/money/amount";
import type { Spend } from "@/lib/money/model";
import type { MonthStats } from "@/lib/money/stats";
import { KindChip } from "./kind-chip";
import { MoneyEntryButton } from "./money-entry-button";

/** The most of today's expenses the card lists. */
const TODAY_ROWS = 5;

/** What's left this month in words: "₹3,240 left", or "Over by ₹320" with a warning icon, never colour alone. */
export function LeftNote({ left }: { left: number }) {
  if (left >= 0) return <span className="font-mono">{formatRupees(left)} left</span>;
  return (
    <span className="inline-flex items-center gap-1.5 text-bad">
      <WarnIcon className="shrink-0" />
      Over by <span className="font-mono">{formatRupees(-left)}</span>
    </span>
  );
}

interface TodaySpendingCardProps {
  month: MonthStats;
  /** Today's expenses, newest last. */
  today: readonly Spend[];
}

/**
 * Spending on the Today page (docs/MONEY.md): what's left this month,
 * today's expenses, and Log spending, which opens quick entry as m does.
 */
export function TodaySpendingCard({ month, today }: TodaySpendingCardProps) {
  const name = MONTHS[Number(month.month.slice(5, 7)) - 1] ?? month.month;
  const shown = today.slice(-TODAY_ROWS).toReversed();
  return (
    <Card title={`Spending · ${name}`} meta={<LeftNote left={month.left} />}>
      {shown.length === 0 ? (
        <p className="px-5 py-4 text-text-muted">Nothing logged today.</p>
      ) : (
        <ul aria-label="Today's expenses" className="divide-y divide-border-subtle">
          {shown.map((spend) => (
            <li key={spend.id} className="flex items-center gap-3 px-5 py-3">
              <span className="w-20 shrink-0 font-mono font-semibold">{formatRupees(spend.amountPaise)}</span>
              <span className="min-w-0 flex-1 truncate">{spend.remarks}</span>
              <KindChip kind={spend.kind} />
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle px-5 py-3">
        <span className="text-xs text-text-muted">
          Spent <span className="font-mono">{formatRupees(month.spent)}</span> this month
          {today.length > TODAY_ROWS ? ` · ${today.length - TODAY_ROWS} more today` : ""}
        </span>
        <span className="flex items-center gap-3">
          <Link href={`/spending/${month.month}`} className="text-xs font-medium text-text-soft underline underline-offset-2 hover:text-text">
            Spending
          </Link>
          <MoneyEntryButton className={SMALL_BUTTON}>
            Log spending
            <kbd aria-hidden className="ml-2 hidden rounded-kbd border border-border-strong px-1.5 font-mono text-xs text-text-muted md:inline">
              M
            </kbd>
          </MoneyEntryButton>
        </span>
      </div>
    </Card>
  );
}
