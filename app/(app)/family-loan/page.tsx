import type { Metadata } from "next";
import { Suspense } from "react";
import { LoanFundedNote } from "@/components/money/investment-views";
import { LoanMonths, OutstandingTile } from "@/components/money/loan-views";
import { MoneyEntryButton } from "@/components/money/money-entry-button";
import { NoteList } from "@/components/money/note-list";
import { UndoBar } from "@/components/money/undo-bar";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/ui/controls";
import { LoadError } from "@/components/ui/load-error";
import { istDay } from "@/lib/date";
import { loadPortfolio } from "@/lib/money/invest/load";
import { investmentsOf, loanFundedValue } from "@/lib/money/invest/views";
import { loadLedger } from "@/lib/money/load";
import { monthOf, monthStats, outstanding, repaidByExpense } from "@/lib/money/stats";
import { monthsSoFar } from "@/lib/money/views";
import { createClient } from "@/lib/supabase/server";
import { deleteLoanMove, saveLoanMove } from "../money-actions";

export const metadata: Metadata = { title: "Family loan" };

/**
 * The family loan (docs/MONEY.md): money borrowed from your parents beyond
 * the allowance, and what you've paid back. What you owe always shows.
 */
export default function FamilyLoanPage() {
  return (
    <>
      <PageHeader title="Family loan" meta="Money" />
      <Suspense fallback={<LoanSkeleton />}>
        <Loan />
      </Suspense>
      <UndoBar />
    </>
  );
}

/** The ledger and the portfolio, read with the session (RLS), and the clock, read once the request has started. */
async function readLoan() {
  const supabase = await createClient();
  const now = Date.now();
  const [ledger, portfolio] = await Promise.all([loadLedger(supabase), loadPortfolio(supabase)]);
  return { now, today: istDay(now), ledger, portfolio };
}

async function Loan() {
  const { now, today, ledger, portfolio } = await readLoan();
  if (!ledger.ok) {
    return (
      <Card title="Family loan">
        <LoadError error={`Couldn't read the family loan: ${ledger.error}`} />
      </Card>
    );
  }
  const data = ledger.data;
  const repaid = repaidByExpense(data.credits);
  const months = monthsSoFar(monthOf(today)).map((month) => monthStats(data, month, repaid));
  const moves = data.loan
    .toReversed()
    .map((move) => ({ id: move.id, day: move.day, amountPaise: move.amountPaise, note: move.note, loan: { kind: move.kind, purpose: move.purpose } }));
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-stretch gap-3">
          <OutstandingTile loan={data.loan} outstanding={outstanding(data.loan)} />
          {portfolio.ok ? <LoanFundedNote funded={loanFundedValue(investmentsOf(portfolio.data, now))} /> : null}
        </div>
        <div className="flex flex-wrap gap-3">
          <MoneyEntryButton mode="borrowed" className={PRIMARY_BUTTON}>
            Log borrowed
          </MoneyEntryButton>
          <MoneyEntryButton mode="repaid" className={SECONDARY_BUTTON}>
            Log repaid
          </MoneyEntryButton>
        </div>
      </div>
      <Card title="By month" meta="Allowance, spent, borrowed and repaid">
        <LoanMonths months={months} />
      </Card>
      {portfolio.ok ? null : <LoadError error={`Couldn't read what the loan's investments are worth: ${portfolio.error}`} />}
      <Card title="Every movement" meta="A buy on Investments can say an investing borrowing paid for it">
        {moves.length === 0 ? (
          <p className="px-5 py-4 text-text-muted">Nothing borrowed yet. Log what you borrow beyond the allowance, and what you pay back.</p>
        ) : (
          <NoteList rows={moves} what="Family loan" today={today} actions={{ save: saveLoanMove, remove: deleteLoanMove }} />
        )}
      </Card>
    </>
  );
}

function LoanSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-1 rounded-card border border-border px-5 py-4">
      <span className="h-3 w-24 rounded-kbd bg-surface-active motion-safe:animate-pulse" />
      <span className="h-10 w-48 rounded-kbd bg-surface-active motion-safe:animate-pulse" />
    </div>
  );
}
