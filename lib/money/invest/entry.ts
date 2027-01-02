import { formatShortDay } from "@/lib/date";
import { formatRupees, paiseInput, parsePaise } from "../amount";
import { MAX_QUANTITY, type ActionKind, type CorporateAction, type Dividend, type Side, type SymbolInfo, type Trade } from "./model";

/*
 * Quick entry's Trade tab (docs/MONEY.md, round 2): what it reads when it
 * opens, and what it sends for the form as typed, worked out apart from the
 * dialog so it's tested. The id is made when the dialog opens, so pressing
 * Log again after a failure writes the same trade.
 */

/** A family-loan borrowing for investing, for "Paid with". */
export interface InvestingLoan {
  id: string;
  day: string;
  amountPaise: number;
  note: string | null;
}

/** What the Trade tab reads when it opens. */
export interface TradeEntryData {
  /** What you hold now, for a sell: each symbol with its shares. */
  held: { symbol: string; name: string; quantity: number }[];
  loans: InvestingLoan[];
}

export interface TradeForm {
  id: string;
  side: Side;
  symbol: string;
  quantity: string;
  price: string;
  charges: string;
  note: string;
  day: string;
  /** The borrowing that paid for a buy, or "" for none. */
  loanId: string;
}

export type TradeFocus = "symbol" | "quantity" | "price" | "charges";

export type TradeRequest =
  | { ok: true; input: unknown; logged: string }
  | { ok: false; error: string; focus: TradeFocus };

const WHOLE = /^\d{1,9}$/;

/** The change the Trade tab makes, or why it can't yet. */
export function tradeRequest(form: TradeForm): TradeRequest {
  const symbol = form.symbol.trim().toUpperCase();
  if (symbol === "") return { ok: false, error: "Type the NSE symbol, like RELIANCE or NIFTYBEES.", focus: "symbol" };
  const quantityText = form.quantity.trim().replaceAll(",", "");
  if (!WHOLE.test(quantityText) || Number(quantityText) === 0) return { ok: false, error: "Type how many shares, a whole number.", focus: "quantity" };
  const quantity = Number(quantityText);
  if (quantity > MAX_QUANTITY) return { ok: false, error: `That's over ${MAX_QUANTITY.toLocaleString("en-IN")} shares.`, focus: "quantity" };
  const pricePaise = parsePaise(form.price);
  if (pricePaise === null || pricePaise === 0) return { ok: false, error: "Type the price of one share, like 1230.70.", focus: "price" };
  const chargesPaise = form.charges.trim() === "" ? 0 : parsePaise(form.charges);
  if (chargesPaise === null) return { ok: false, error: "Type the charges in rupees, like 15.93, or leave them empty.", focus: "charges" };
  const input = {
    id: form.id,
    day: form.day,
    symbol,
    side: form.side,
    quantity,
    pricePaise,
    chargesPaise,
    note: form.note,
    loanId: form.side === "buy" && form.loanId !== "" ? form.loanId : null,
  };
  const verb = form.side === "buy" ? "Bought" : "Sold";
  const shares = `${quantity.toLocaleString("en-IN")} ${symbol}`;
  return { ok: true, input, logged: `${verb} ${shares} at ${formatRupees(pricePaise)}.` };
}

/** What the symbol search shows for each match: "RELIANCE · Reliance Industries Limited". */
export function symbolLabel(info: Pick<SymbolInfo, "symbol" | "name" | "kind">): string {
  return `${info.symbol} · ${info.name}${info.kind === "etf" && !/\betf\b/i.test(info.name) ? " (ETF)" : ""}`;
}

/** A borrowing as "Paid with" lists it: "₹20,000 on Sat 2 Jan · index fund". */
export function loanLabel(loan: InvestingLoan): string {
  return `${formatRupees(loan.amountPaise)} on ${formatShortDay(loan.day)}${loan.note ? ` · ${loan.note}` : ""}`;
}

/** What the Trade tab reads, from the holdings and the family loan's investing borrowings (newest first). */
export function tradeEntryData(
  held: readonly { symbol: string; name: string; quantity: number }[],
  loan: readonly { id: string; day: string; kind: string; amountPaise: number; purpose: string | null; note: string | null }[],
): TradeEntryData {
  return {
    held: held.map((row) => ({ symbol: row.symbol, name: row.name, quantity: row.quantity })).toSorted((a, b) => a.symbol.localeCompare(b.symbol)),
    loans: loan
      .filter((move) => move.kind === "borrowed" && move.purpose === "investing")
      .map((move) => ({ id: move.id, day: move.day, amountPaise: move.amountPaise, note: move.note }))
      .toSorted((a, b) => b.day.localeCompare(a.day)),
  };
}

/** A saved trade as the form shows it to edit. */
export function tradeFormOf(trade: Trade): TradeForm {
  return {
    id: trade.id,
    side: trade.side,
    symbol: trade.symbol,
    quantity: String(trade.quantity),
    price: paiseInput(trade.pricePaise),
    charges: trade.chargesPaise === 0 ? "" : paiseInput(trade.chargesPaise),
    note: trade.note ?? "",
    day: trade.day,
    loanId: trade.loanId ?? "",
  };
}

/** A trade as saveTrade takes it: what Undo puts back after a delete, in its place among the day's. */
export const tradeInput = (trade: Trade) => ({
  id: trade.id,
  day: trade.day,
  symbol: trade.symbol,
  side: trade.side,
  quantity: trade.quantity,
  pricePaise: trade.pricePaise,
  chargesPaise: trade.chargesPaise,
  note: trade.note,
  loanId: trade.loanId,
  createdAt: trade.createdAt,
});

export interface DividendForm {
  id: string;
  symbol: string;
  amount: string;
  day: string;
  note: string;
}

type Made = { ok: true; input: unknown } | { ok: false; error: string };

/** A dividend's form as saveDividend takes it, or what's wrong. */
export function dividendRequest(form: DividendForm): Made {
  const symbol = form.symbol.trim().toUpperCase();
  if (symbol === "") return { ok: false, error: "Type the symbol that paid it." };
  const amountPaise = parsePaise(form.amount);
  if (amountPaise === null || amountPaise === 0) return { ok: false, error: "Type the amount, like 120." };
  return { ok: true, input: { id: form.id, symbol, day: form.day, amountPaise, note: form.note } };
}

export const dividendFormOf = (dividend: Dividend): DividendForm => ({
  id: dividend.id,
  symbol: dividend.symbol,
  amount: paiseInput(dividend.amountPaise),
  day: dividend.day,
  note: dividend.note ?? "",
});

export interface ActionForm {
  id: string;
  symbol: string;
  kind: ActionKind;
  perHeld: string;
  newShares: string;
  day: string;
  note: string;
}

const RATIO = /^\d{1,4}$/;

/** A split's or bonus issue's form as saveAction takes it, or what's wrong. */
export function actionRequest(form: ActionForm): Made {
  const symbol = form.symbol.trim().toUpperCase();
  if (symbol === "") return { ok: false, error: "Type the symbol." };
  const perHeld = form.perHeld.trim();
  const newShares = form.newShares.trim();
  if (!RATIO.test(perHeld) || !RATIO.test(newShares) || Number(perHeld) === 0 || Number(newShares) === 0) {
    return { ok: false, error: form.kind === "split" ? "Type the split as whole shares, like 1 becomes 5." : "Type the bonus as whole shares, like 1 for every 2." };
  }
  return { ok: true, input: { id: form.id, symbol, day: form.day, kind: form.kind, perHeld: Number(perHeld), newShares: Number(newShares), note: form.note } };
}

export const actionFormOf = (action: CorporateAction): ActionForm => ({
  id: action.id,
  symbol: action.symbol,
  kind: action.kind,
  perHeld: String(action.perHeld),
  newShares: String(action.newShares),
  day: action.day,
  note: action.note ?? "",
});

/** A split or bonus in words: "Split: 1 became 5", "Bonus: 1 for every 2". */
export function actionWords(action: Pick<CorporateAction, "kind" | "perHeld" | "newShares">): string {
  return action.kind === "split" ? `Split: ${action.perHeld} became ${action.newShares}` : `Bonus: ${action.newShares} for every ${action.perHeld}`;
}
