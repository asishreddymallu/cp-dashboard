import { istDay } from "@/lib/date";
import { paiseDecimal } from "../amount";
import { blank, count, date, money, percent, text, type Cell, type Sheet } from "../xlsx";
import { actionWords } from "./entry";
import { replay } from "./lots";
import type { Portfolio } from "./model";
import { investmentsOf } from "./views";

/*
 * The Money download's Investments sheet (docs/MONEY.md, round 2): the
 * period's trades, dividends, splits and bonus issues, the charges paid on
 * its trades, then the holdings at the period's end (with the charges paid
 * on the shares still held): at the latest prices for a period that runs to
 * today, otherwise at each symbol's last close on or before its last day.
 */

const COLUMNS = [
  { header: "Date", width: 12 },
  { header: "Symbol", width: 14 },
  { header: "Name", width: 30 },
  { header: "Type", width: 20 },
  { header: "Shares", width: 10 },
  { header: "Price", width: 14 },
  { header: "Charges", width: 12 },
  { header: "Amount", width: 14 },
  { header: "Paid with", width: 14 },
  // Only the holdings use it: the charges on the shares still held.
  { header: "", width: 16 },
];

const rupees = (paise: number) => money(paiseDecimal(paise));

export interface SheetPeriod {
  /** Whether a day falls in the period. */
  within: (day: string) => boolean;
  /** The period's last day: the holdings are shown as they were at its end. */
  endDay: string;
}

interface HeldAtEnd {
  symbol: string;
  quantity: number;
  costPaise: number;
  chargesPaise: number;
  pricePaise: number | null;
}

/** Each holding at the period's end, with the price it's valued at then. */
function holdingsAt(portfolio: Portfolio, period: SheetPeriod, now: number): HeldAtEnd[] {
  if (period.endDay >= istDay(now)) {
    return investmentsOf(portfolio, now).holdings.map((row) => ({ symbol: row.symbol, quantity: row.quantity, costPaise: row.costPaise, chargesPaise: row.chargesPaise, pricePaise: row.price?.pricePaise ?? null }));
  }
  const replayed = replay(portfolio.trades, portfolio.actions, period.endDay);
  if (!replayed.ok) return [];
  const lastClose = new Map<string, number>();
  for (const close of portfolio.closes.filter((each) => each.day <= period.endDay).toSorted((a, b) => a.day.localeCompare(b.day))) lastClose.set(close.symbol, close.closePaise);
  return [...replayed.positions.values()]
    .filter((position) => position.quantity > 0)
    .map((position) => ({ symbol: position.symbol, quantity: position.quantity, costPaise: position.costPaise, chargesPaise: position.chargesPaise, pricePaise: lastClose.get(position.symbol) ?? null }))
    .toSorted((a, b) => a.symbol.localeCompare(b.symbol));
}

export function investmentsSheet(portfolio: Portfolio, period: SheetPeriod, now: number): Sheet {
  const names = new Map(portfolio.symbols.map((info) => [info.symbol, info.name]));
  const name = (symbol: string) => text(names.get(symbol) ?? symbol);
  const activity: { day: string; order: number; cells: Cell[] }[] = [
    ...portfolio.trades.filter((trade) => period.within(trade.day)).map((trade) => {
      const gross = trade.quantity * trade.pricePaise;
      return {
        day: trade.day,
        order: trade.side === "buy" ? 1 : 2,
        cells: [
          date(trade.day),
          text(trade.symbol),
          name(trade.symbol),
          text(trade.side === "buy" ? "Buy" : "Sell"),
          count(trade.quantity),
          rupees(trade.pricePaise),
          trade.chargesPaise > 0 ? rupees(trade.chargesPaise) : blank,
          rupees(trade.side === "buy" ? gross + trade.chargesPaise : gross - trade.chargesPaise),
          trade.loanId === null ? blank : text("Family loan"),
        ],
      };
    }),
    ...portfolio.dividends.filter((dividend) => period.within(dividend.day)).map((dividend) => ({
      day: dividend.day,
      order: 3,
      cells: [date(dividend.day), text(dividend.symbol), name(dividend.symbol), text("Dividend"), blank, blank, blank, rupees(dividend.amountPaise), blank],
    })),
    ...portfolio.actions.filter((action) => period.within(action.day)).map((action) => ({
      day: action.day,
      order: 0,
      cells: [date(action.day), text(action.symbol), name(action.symbol), text(actionWords(action)), blank, blank, blank, blank, blank],
    })),
  ];
  const rows: Cell[][] = activity.toSorted((a, b) => a.day.localeCompare(b.day) || a.order - b.order).map((row) => row.cells);
  const chargesPaid = portfolio.trades.filter((trade) => period.within(trade.day)).reduce((total, trade) => total + trade.chargesPaise, 0);
  const chargesRow: Cell[][] = chargesPaid > 0 ? [[blank, text("Charges paid"), blank, blank, blank, blank, rupees(chargesPaid)]] : [];

  const held = holdingsAt(portfolio, period, now);
  const holdings: Cell[][] = [
    [],
    [date(period.endDay), text(`Holdings on this day`)],
    [text(""), text("Symbol"), text("Name"), text("Average cost"), text("Shares"), text("Price"), text("Cost"), text("Value"), text("P&L %"), text("Charges on these")].map((cell, index) => (index === 0 ? blank : cell)),
    ...held.map((row) => {
      const value = row.pricePaise === null ? null : row.quantity * row.pricePaise;
      return [
        blank,
        text(row.symbol),
        name(row.symbol),
        rupees(Math.round(row.costPaise / row.quantity)),
        count(row.quantity),
        row.pricePaise === null ? text("No price") : rupees(row.pricePaise),
        rupees(row.costPaise),
        value === null ? blank : rupees(value),
        value === null || row.costPaise === 0 ? blank : percent((value - row.costPaise) / row.costPaise),
        rupees(row.chargesPaise),
      ];
    }),
  ];
  return { name: "Investments", columns: COLUMNS, rows: [...rows, ...chargesRow, ...(held.length > 0 ? holdings : [])] };
}
