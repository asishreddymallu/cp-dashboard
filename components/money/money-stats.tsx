import Link from "next/link";
import { StatTile } from "@/components/ui/stat-tile";
import { formatRupees } from "@/lib/money/amount";
import type { Category } from "@/lib/money/model";
import type { MonthStats } from "@/lib/money/stats";
import { categoryLines, MONTH_NAMES } from "@/lib/money/views";
import { LeftNote } from "./today-spending-card";

type Totals = Omit<MonthStats, "month">;

/**
 * A month's or a year's numbers as stat tiles (docs/MONEY.md): my spending
 * (Need and Want, net of repayments), Father's apart, credits, the
 * allowance, and what's left.
 */
export function MoneyTiles({ stats }: { stats: Totals }) {
  return (
    <div className="flex flex-wrap gap-3">
      <StatTile label="Spent" value={formatRupees(stats.spent)} />
      <StatTile label="Need" value={<span className="text-warn">{formatRupees(stats.need)}</span>} />
      <StatTile label="Want" value={<span className="text-course-violet">{formatRupees(stats.want)}</span>} />
      <StatTile label="Father" value={formatRupees(stats.father)} />
      <StatTile label="Credits" value={formatRupees(stats.credits)} />
      <StatTile label="Allowance" value={formatRupees(stats.allowance)} />
      <StatTile label={stats.left < 0 ? "Over" : "Left"} value={<span className={stats.left < 0 ? "text-bad" : ""}>{formatRupees(Math.abs(stats.left))}</span>} />
    </div>
  );
}

/**
 * The year's twelve months as linked cards: what was spent, what's left or
 * over, and Father's when there's any. Months to come are muted.
 */
export function MonthGrid({ months, current }: { months: readonly MonthStats[]; current: string }) {
  return (
    <ol aria-label="Months" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {months.map((stats, index) => {
        const name = MONTH_NAMES[index] ?? stats.month;
        if (stats.month > current) {
          return (
            <li key={stats.month} className="rounded-card border border-border-subtle px-4 py-3 text-text-muted">
              <p className="font-medium">{name}</p>
              <p className="text-xs">To come</p>
            </li>
          );
        }
        const empty = stats.spent === 0 && stats.father === 0 && stats.allowance === 0 && stats.credits === 0;
        return (
          <li key={stats.month}>
            <Link
              href={`/spending/${stats.month}`}
              aria-current={stats.month === current ? "date" : undefined}
              className="flex h-full flex-col gap-1 rounded-card border border-border px-4 py-3 hover:bg-surface-hover aria-[current=date]:border-border-strong"
            >
              <span className="font-medium">{name}</span>
              <span className="font-mono text-lg font-semibold">{formatRupees(stats.spent)}</span>
              <span className="text-xs text-text-muted">
                {empty ? "Nothing logged" : <LeftNote left={stats.left} />}
                {stats.father > 0 ? ` · Father ${formatRupees(stats.father)}` : ""}
              </span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

/** Spending by category, biggest first, each a bar of its share; the untagged link to the month's filter when given. */
export function CategoryBreakdown({ byCategory, categories, untaggedHref }: { byCategory: ReadonlyMap<string, number>; categories: readonly Category[]; untaggedHref?: string }) {
  const lines = categoryLines(byCategory, categories);
  if (lines.length === 0) return <p className="px-5 py-4 text-text-muted">Nothing spent yet.</p>;
  return (
    <ul className="flex flex-col gap-3 px-5 py-4">
      {lines.map((line) => (
        <li key={line.id} className="flex flex-col gap-1">
          <div className="flex items-baseline justify-between gap-3">
            <span className={line.id === "" ? "text-warn" : ""}>
              {line.id === "" && untaggedHref ? (
                <Link href={untaggedHref} className="underline underline-offset-2">
                  {line.name}
                </Link>
              ) : (
                line.name
              )}
            </span>
            <span className="font-mono text-sm">
              {formatRupees(line.amountPaise)} <span className="text-text-muted">{line.percent.toFixed(1)}%</span>
            </span>
          </div>
          <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-track">
            <div className="h-full origin-left rounded-full bg-text-soft" style={{ transform: `scaleX(${line.percent / 100})` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
