import type { Metadata } from "next";
import { Suspense } from "react";
import { DownloadLink } from "@/components/money/download-link";
import { ActionList, DividendList, TradeList } from "@/components/money/investment-activity";
import { AllocationList, HoldingsList, InvestTiles, PriceStatus } from "@/components/money/investment-views";
import { MoneyEntryButton } from "@/components/money/money-entry-button";
import { UndoBar } from "@/components/money/undo-bar";
import { ValueChart } from "@/components/money/value-chart";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { PRIMARY_BUTTON } from "@/components/ui/controls";
import { WarnIcon } from "@/components/ui/icons";
import { LoadError } from "@/components/ui/load-error";
import { istDay } from "@/lib/date";
import { tradeEntryData } from "@/lib/money/invest/entry";
import { loadPortfolio } from "@/lib/money/invest/load";
import { allocationOf, investmentsOf, valueOverTime } from "@/lib/money/invest/views";
import { loadLedger } from "@/lib/money/load";
import { createClient } from "@/lib/supabase/server";
import { deleteAction, deleteDividend, deleteTrade, saveAction, saveDividend, saveTrade, searchSymbols } from "../invest-actions";

export const metadata: Metadata = { title: "Investments" };

/**
 * Investments (docs/MONEY.md, round 2): NSE stocks and ETFs you've bought
 * and sold, valued at the prices Kernel fetches on a schedule. Tracking
 * only: Kernel places no orders and gives no advice.
 */
export default function InvestmentsPage() {
  return (
    <>
      <PageHeader title="Investments" meta="Money" />
      <Suspense fallback={<InvestSkeleton />}>
        <Investments />
      </Suspense>
      <UndoBar />
    </>
  );
}

/** The portfolio and the family loan, read with the session (RLS), and the clock, read once the request has started. */
async function readInvestments() {
  const supabase = await createClient();
  const now = Date.now();
  const [portfolio, ledger] = await Promise.all([loadPortfolio(supabase), loadLedger(supabase)]);
  return { now, portfolio, ledger };
}

async function Investments() {
  const { now, portfolio, ledger } = await readInvestments();
  if (!portfolio.ok || !ledger.ok) {
    const error = !portfolio.ok ? portfolio.error : ledger.ok ? "" : ledger.error;
    return (
      <Card title="Investments">
        <LoadError error={`Couldn't read your investments: ${error}`} />
      </Card>
    );
  }
  const data = portfolio.data;
  const today = istDay(now);
  const { holdings, summary, problem } = investmentsOf(data, now);
  const latest = holdings.map((row) => row.price).filter((price) => price !== null).toSorted((a, b) => (b.at ?? 0) - (a.at ?? 0) || b.day.localeCompare(a.day))[0] ?? null;
  const names = new Map(data.symbols.map((info) => [info.symbol, info.name]));
  const traded = data.symbols.map((info) => info.symbol);
  const entry = tradeEntryData(holdings, ledger.data.loan);
  const points = valueOverTime(data, now);
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        {data.trades.length > 0 ? <PriceStatus state={data.state} latest={latest} now={now} /> : <p className="text-text-muted">Tracking only: Kernel places no orders and gives no advice.</p>}
        <div className="flex flex-wrap gap-3">
          <DownloadLink query="all=1">Download everything</DownloadLink>
          <MoneyEntryButton mode="trade" className={PRIMARY_BUTTON}>
            Log trade
          </MoneyEntryButton>
        </div>
      </div>
      {problem ? (
        <p role="alert" className="flex items-start gap-2 text-bad">
          <WarnIcon className="mt-0.75 shrink-0" />
          {problem}
        </p>
      ) : null}
      {data.trades.length === 0 ? (
        <Card title="Holdings">
          <p className="px-5 py-4 text-text-muted">Nothing logged yet. Log each buy and sell with Log trade, or m then Trade; Kernel fetches the prices.</p>
        </Card>
      ) : (
        <>
          <InvestTiles summary={summary} today={today} />
          <Card title="Holdings" meta={`${holdings.length} held · largest first`}>
            {holdings.length === 0 ? <p className="px-5 py-4 text-text-muted">Nothing held now: everything bought has been sold.</p> : <HoldingsList holdings={holdings} today={today} />}
          </Card>
          <div className="grid gap-5 lg:grid-cols-[2fr_3fr]">
            <Card title="Allocation" meta="Share of the value">
              <AllocationList rows={allocationOf(holdings)} />
            </Card>
            <Card title="Value over time" meta="At each trading day's close">
              <ValueChart points={points} />
            </Card>
          </div>
        </>
      )}
      <Card title="Trades" meta="Newest first">
        {data.trades.length === 0 ? (
          <p className="px-5 py-4 text-text-muted">No trades yet.</p>
        ) : (
          <TradeList trades={data.trades.toReversed()} names={names} today={today} data={entry} search={searchSymbols} actions={{ save: saveTrade, remove: deleteTrade }} />
        )}
      </Card>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Dividends" meta="Income that counts in the returns, not in Spending">
          <DividendList dividends={data.dividends.toReversed()} today={today} symbols={traded} actions={{ save: saveDividend, remove: deleteDividend }} />
        </Card>
        <Card title="Splits and bonus issues" meta="Keep the shares right">
          <ActionList items={data.actions.toReversed()} today={today} symbols={traded} actions={{ save: saveAction, remove: deleteAction }} />
        </Card>
      </div>
    </>
  );
}

function InvestSkeleton() {
  return (
    <div aria-hidden className="flex flex-wrap gap-3">
      {Array.from({ length: 5 }, (_, index) => (
        <span key={index} className="h-16 w-32 rounded-button bg-surface-active motion-safe:animate-pulse" />
      ))}
    </div>
  );
}
