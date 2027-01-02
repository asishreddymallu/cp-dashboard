import Link from "next/link";
import { Card } from "@/components/ui/card";
import { SMALL_BUTTON } from "@/components/ui/controls";
import { WarnIcon } from "@/components/ui/icons";
import { formatShortDay, istDay } from "@/lib/date";
import { formatRupees } from "@/lib/money/amount";
import type { PriceState } from "@/lib/money/invest/model";
import { priceHealth } from "@/lib/money/invest/prices";
import type { Summary } from "@/lib/money/invest/views";
import { Signed } from "./investment-views";
import { MoneyEntryButton } from "./money-entry-button";

interface TodayInvestmentsCardProps {
  summary: Summary;
  state: PriceState;
  held: number;
  now: number;
}

/**
 * Investments on the Today page (Money, round 2): the portfolio's value and
 * the day's change, with a warning when the prices may be out of date.
 */
export function TodayInvestmentsCard({ summary, state, held, now }: TodayInvestmentsCardProps) {
  const today = istDay(now);
  const health = priceHealth(state, now);
  const dayLabel = summary.dayChangeDay === null || summary.dayChangeDay === today ? "today" : `on ${formatShortDay(summary.dayChangeDay)}`;
  return (
    <Card title="Investments" meta={held > 0 ? `${held} held` : undefined}>
      {held === 0 ? (
        <p className="px-5 py-4 text-text-muted">Nothing held. Log a buy, and Kernel fetches its price.</p>
      ) : (
        <div className="flex flex-col gap-1 px-5 py-4">
          <p className="font-mono text-2xl font-semibold">{formatRupees(summary.valuePaise)}</p>
          <p className="text-text-muted">
            <Signed paise={summary.dayChangePaise} className="font-mono" /> {dayLabel} · P&amp;L <Signed paise={summary.pnlPaise} rate={summary.pnlRate} className="font-mono" />
          </p>
          {health.kind === "ok" ? null : (
            <p className="flex items-start gap-2 text-xs text-warn">
              <WarnIcon className="mt-0.5 shrink-0" />
              {health.kind === "never" ? "Prices haven't been fetched yet." : "Prices may be out of date: the last fetch failed or didn't run."}
            </p>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border-subtle px-5 py-3">
        <Link href="/investments" className="text-xs font-medium text-text-soft underline underline-offset-2 hover:text-text">
          Investments
        </Link>
        <MoneyEntryButton mode="trade" className={SMALL_BUTTON}>
          Log trade
        </MoneyEntryButton>
      </div>
    </Card>
  );
}
