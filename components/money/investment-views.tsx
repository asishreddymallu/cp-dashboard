import type { ReactNode } from "react";
import { StatTile } from "@/components/ui/stat-tile";
import { WarnIcon } from "@/components/ui/icons";
import { formatShortDay, istDay } from "@/lib/date";
import { formatRupees } from "@/lib/money/amount";
import { direction, formatRate, formatSigned, priceAsOf, ranAt } from "@/lib/money/invest/format";
import type { PriceState } from "@/lib/money/invest/model";
import { priceHealth } from "@/lib/money/invest/prices";
import type { AllocationRow, HoldingRow, LoanFunded, Summary } from "@/lib/money/invest/views";

/*
 * The Investments page's parts (docs/MONEY.md, round 2), drawn on the server.
 * A gain is `ok` with ▲ and a plus, a loss `bad` with ▼ and a minus: colour
 * never carries it alone.
 */

const TONE = { up: "text-ok", down: "text-bad", flat: "" } as const;
const ARROW = { up: "▲", down: "▼", flat: "" } as const;

/** A signed amount, optionally with its rate, in the colour and arrow of its direction. */
export function Signed({ paise, rate, className = "" }: { paise: number; rate?: number | null; className?: string }) {
  const way = direction(paise);
  return (
    <span className={`${TONE[way]} ${className}`}>
      {way === "flat" ? null : (
        <span aria-hidden className="mr-1 text-[0.7em]">
          {ARROW[way]}
        </span>
      )}
      {formatSigned(paise)}
      {rate === undefined || rate === null ? null : <span className="ml-1.5 text-[0.8em]">{formatRate(rate)}</span>}
    </span>
  );
}

/**
 * When the prices are from, and a clear warning when they may be out of
 * date: the last run failed, none has gone through for 45 minutes, or none ever has.
 */
export function PriceStatus({ state, latest, now }: { state: PriceState; latest: { day: string; at: number | null } | null; now: number }) {
  const today = istDay(now);
  const health = priceHealth(state, now);
  const asOf = latest ? `Prices as of ${priceAsOf(latest, today)}` : "No prices yet";
  if (health.kind === "ok") {
    return <p className="text-text-muted">{asOf} · NSE&rsquo;s close replaces Yahoo&rsquo;s each trading day at about 16:35.</p>;
  }
  const message =
    health.kind === "never"
      ? "Prices haven't been fetched yet: the schedule fetches them every 15 minutes, starting within 15 minutes of a deploy."
      : `Prices may be out of date: the last fetch that went through was ${ranAt(health.lastOkAt, today, istDay(health.lastOkAt))}.`;
  return (
    <div role="status" className="flex flex-col gap-1">
      <p className="flex items-start gap-2 text-warn">
        <WarnIcon className="mt-0.75 shrink-0" />
        <span>
          {message} {asOf}.
        </span>
      </p>
      {health.error ? <p className="pl-6 font-mono text-xs text-text-muted">{health.error}</p> : null}
    </div>
  );
}

/** The totals as stat tiles: invested, value, P&L, the day's change, the annual return, and this financial year's charges. */
export function InvestTiles({ summary, today }: { summary: Summary; today: string }) {
  const dayLabel = summary.dayChangeDay === null || summary.dayChangeDay === today ? "Today" : `On ${formatShortDay(summary.dayChangeDay)}`;
  const annual = summary.annual;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-3">
        <StatTile label="Invested" value={formatRupees(summary.investedPaise)} />
        <StatTile label="Current value" value={formatRupees(summary.valuePaise)} />
        <StatTile label="P&L" value={<Signed paise={summary.pnlPaise} rate={summary.pnlRate} />} />
        <StatTile label={dayLabel} value={<Signed paise={summary.dayChangePaise} />} />
        <StatTile
          label={annual?.kind === "simple" ? "Return so far" : "Annual return (XIRR)"}
          value={annual ? <span className={TONE[direction(annual.rate)]}>{formatRate(annual.rate)}</span> : <span className="text-text-muted">—</span>}
        />
        <StatTile label={`Charges paid, ${summary.charges.year.label}`} value={formatRupees(summary.charges.yearPaise)} />
      </div>
      <p className="text-xs text-text-muted">
        Booked <span className="font-mono text-text-soft">{formatSigned(summary.realisedPaise)}</span> · dividends{" "}
        <span className="font-mono text-text-soft">{formatRupees(summary.dividendsPaise)}</span> · charges{" "}
        <span className="font-mono text-text-soft">{formatRupees(summary.charges.allTimePaise)}</span> all time
        {annual?.kind === "simple" ? " · the yearly rate shows once your first buy is 90 days old" : ""}
        {summary.unpriced.length > 0 ? ` · no price yet for ${summary.unpriced.join(", ")}: counted at cost` : ""}
      </p>
    </div>
  );
}

/** Each holding as a row of labelled figures: seven to a row from `lg`, two on a phone, so nothing scrolls sideways. */
export function HoldingsList({ holdings, today }: { holdings: readonly HoldingRow[]; today: string }) {
  return (
    <ul className="divide-y divide-border-subtle">
      {holdings.map((row) => (
        <li key={row.symbol} className="flex flex-col gap-2 px-5 py-3.5 lg:flex-row lg:items-center">
          <div className="min-w-0 lg:w-56 lg:shrink-0">
            <p className="font-mono font-semibold">{row.symbol}</p>
            <p className="truncate text-xs text-text-muted">
              {row.name}
              {row.price ? ` · ${priceAsOf(row.price, today)}` : " · no price yet"}
            </p>
          </div>
          <dl className="grid flex-1 grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-3 lg:grid-cols-7">
            <Figure label="Shares" value={row.quantity.toLocaleString("en-IN")} />
            <Figure label="Avg cost" value={formatRupees(row.averagePaise)} />
            <Figure label="Price" value={row.price ? formatRupees(row.price.pricePaise) : "—"} />
            <Figure label="Value" value={formatRupees(row.valuePaise)} />
            <Figure label="P&L" value={<Signed paise={row.pnlPaise} rate={row.costPaise > 0 ? row.pnlPaise / row.costPaise : null} />} />
            <Figure label="Day" value={row.dayChangePaise === null ? "—" : <Signed paise={row.dayChangePaise} />} />
            <Figure label="Charges" value={formatRupees(row.chargesPaise)} />
          </dl>
        </li>
      ))}
    </ul>
  );
}

function Figure({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-2 sm:flex-col sm:items-start sm:gap-0">
      <dt className="text-xs text-text-muted">{label}</dt>
      <dd className="font-mono">{value}</dd>
    </div>
  );
}

/** Each holding's share of the value, as Spending's "By category": a name, the amount and share, over a bar. */
export function AllocationList({ rows }: { rows: readonly AllocationRow[] }) {
  if (rows.length === 0) return <p className="px-5 py-4 text-text-muted">Nothing held.</p>;
  return (
    <ul className="flex flex-col gap-3 px-5 py-4">
      {rows.map((row) => (
        <li key={row.symbol} className="flex flex-col gap-1">
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate">
              <span className="font-mono font-medium">{row.symbol}</span> <span className="text-xs text-text-muted">{row.name}</span>
            </span>
            <span className="shrink-0 font-mono text-sm">
              {formatRupees(row.valuePaise)} <span className="text-text-muted">{(row.share * 100).toFixed(1)}%</span>
            </span>
          </div>
          <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-track">
            <div className="h-full origin-left rounded-full bg-text-soft" style={{ transform: `scaleX(${row.share})` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** The Family loan page's line beside Outstanding: what the loan's money is worth now, in the shares still held. */
export function LoanFundedNote({ funded }: { funded: LoanFunded }) {
  if (funded.costPaise === 0 && funded.valuePaise === 0) return null;
  return (
    <dl className="flex flex-col gap-1 rounded-card border border-border px-5 py-4">
      <dt className="text-xs text-text-muted">Invested from the loan, now worth</dt>
      <dd className="font-mono text-2xl font-semibold">{formatRupees(funded.valuePaise)}</dd>
      <dd className="text-text-muted">
        Cost <span className="font-mono text-text-soft">{formatRupees(funded.costPaise)}</span> · <Signed paise={funded.valuePaise - funded.costPaise} className="font-mono" />
      </dd>
    </dl>
  );
}
