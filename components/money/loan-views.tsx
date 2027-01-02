import { formatRupees } from "@/lib/money/amount";
import type { LoanMove } from "@/lib/money/model";
import type { MonthStats } from "@/lib/money/stats";
import { monthTitle } from "@/lib/money/views";

const sum = (moves: readonly LoanMove[], pick: (move: LoanMove) => boolean) =>
  moves.filter(pick).reduce((total, move) => total + move.amountPaise, 0);

/**
 * What you owe your parents, as the Family loan page's one big figure
 * (docs/MONEY.md): all borrowed less all repaid, then the totals under it.
 */
export function OutstandingTile({ loan, outstanding }: { loan: readonly LoanMove[]; outstanding: number }) {
  const borrowed = sum(loan, (move) => move.kind === "borrowed");
  const investing = sum(loan, (move) => move.kind === "borrowed" && move.purpose === "investing");
  const repaid = sum(loan, (move) => move.kind === "repaid");
  return (
    <dl className="flex flex-col gap-1 rounded-card border border-border px-5 py-4">
      <dt className="text-xs text-text-muted">Outstanding</dt>
      <dd className="font-mono text-4xl font-semibold">{formatRupees(outstanding)}</dd>
      <dd className="text-text-muted">
        Borrowed <span className="font-mono text-text-soft">{formatRupees(borrowed)}</span>
        {investing > 0 ? (
          <>
            {" "}
            (<span className="font-mono text-text-soft">{formatRupees(investing)}</span> for investing)
          </>
        ) : null}{" "}
        · repaid <span className="font-mono text-text-soft">{formatRupees(repaid)}</span>
      </dd>
    </dl>
  );
}

/**
 * Each month's allowance, spending, borrowing and repayment, newest first.
 * Four labelled figures a row, two to a row on a phone, so nothing scrolls sideways.
 */
export function LoanMonths({ months }: { months: readonly MonthStats[] }) {
  return (
    <ul className="divide-y divide-border-subtle">
      {months.map((stats) => (
        <li key={stats.month} className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center">
          <span className="w-40 shrink-0 font-medium">{monthTitle(stats.month)}</span>
          <dl className="grid flex-1 grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-4">
            {[
              ["Allowance", stats.allowance],
              ["Spent", stats.spent],
              ["Borrowed", stats.borrowed],
              ["Repaid", stats.repaidToFamily],
            ].map(([label, amount]) => (
              <div key={label} className="flex items-baseline justify-between gap-2 sm:flex-col sm:items-start sm:gap-0">
                <dt className="text-xs text-text-muted">{label}</dt>
                <dd className={`font-mono ${amount === 0 ? "text-text-muted" : ""}`}>{formatRupees(Number(amount))}</dd>
              </div>
            ))}
          </dl>
        </li>
      ))}
    </ul>
  );
}
