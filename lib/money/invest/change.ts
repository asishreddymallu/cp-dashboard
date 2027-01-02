import { z } from "zod";
import { dayText, invalid, optionalText, settle, type Change } from "@/lib/change-result";
import { formatShortDay, istDay } from "@/lib/date";
import { formatRupees } from "../amount";
import { replay, type Oversold } from "./lots";
import { ACTION_KINDS, MAX_CHARGES_PAISE, MAX_NOTE, MAX_PRICE_PAISE, MAX_QUANTITY, MAX_RATIO, SIDES, SYMBOL_PATTERN, type CorporateAction, type SymbolInfo, type Trade } from "./model";
import type { History, InvestWrites } from "./store";

/*
 * Investments' changes (docs/MONEY.md, round 2). Each checks the owner and
 * validates its input first; the writes use the secret key. The server
 * enforces what the tables can't: no future days, a real NSE symbol, no sell
 * of more than was held that day (after every change, whatever it was), and
 * a buy paid for by the family loan names an investing borrowing.
 */

export interface InvestChangeDeps {
  isOwner: () => Promise<boolean>;
  writes: InvestWrites;
  now: () => Date;
}

const TAG = "[investments]";
const SIGNED_OUT = "You're signed out. Sign in again to change your investments.";
const FALLBACK = "That isn't something Investments can save.";
const FUTURE_DAY = "That day hasn't come yet: log it on the day.";
const UNKNOWN_SYMBOL = (symbol: string) => `${symbol} isn't on NSE's list of stocks and ETFs.`;
/** Symbols the search offers at once. */
export const SEARCH_LIMIT = 8;

const id = z.uuid({ error: "That isn't a row here." });
const day = dayText("That isn't a day.");
const symbol = z
  .string()
  .trim()
  .toUpperCase()
  .regex(SYMBOL_PATTERN, { error: "That isn't an NSE symbol, like RELIANCE or NIFTYBEES." });
const note = optionalText(MAX_NOTE, `A note is at most ${MAX_NOTE} characters.`);
const count = (what: string, max: number) =>
  z
    .number({ error: `Type ${what}.` })
    .int({ error: `${what[0]?.toUpperCase()}${what.slice(1)} is whole shares.` })
    .min(1, { error: `${what[0]?.toUpperCase()}${what.slice(1)} can't be 0.` })
    .max(max, { error: `That's over ${max.toLocaleString("en-IN")}.` });

const tradeInput = z
  .object({
    id,
    day,
    symbol,
    side: z.enum(SIDES, { error: "A trade is a buy or a sell." }),
    quantity: count("how many shares", MAX_QUANTITY),
    pricePaise: z
      .number({ error: "Type the price of one share, like 1230.70." })
      .int({ error: "Prices are whole paise." })
      .min(1, { error: "A price can't be ₹0." })
      .max(MAX_PRICE_PAISE, { error: `A share's price is at most ${formatRupees(MAX_PRICE_PAISE)}.` }),
    chargesPaise: z
      .number({ error: "Type the charges, or 0." })
      .int({ error: "Charges are whole paise." })
      .min(0, { error: "Charges can't be below ₹0." })
      .max(MAX_CHARGES_PAISE, { error: `Charges are at most ${formatRupees(MAX_CHARGES_PAISE)}.` }),
    note,
    loanId: id.nullable(),
    /** When it was first written (ms): Undo sends it, so a restored trade keeps its place among the day's. */
    createdAt: z.number().int().positive().optional(),
  })
  .refine((trade) => trade.loanId === null || trade.side === "buy", { error: "Only a buy is paid for by the family loan." });

const actionInput = z
  .object({
    id,
    symbol,
    day,
    kind: z.enum(ACTION_KINDS, { error: "That's a split or a bonus issue." }),
    perHeld: count("the shares it's for", MAX_RATIO),
    newShares: count("the new shares", MAX_RATIO),
    note,
  })
  .refine((action) => action.kind !== "split" || action.perHeld !== action.newShares, { error: "A split changes the number of shares: 1 → 5, or 10 → 1." });

const dividendInput = z.object({
  id,
  symbol,
  day,
  amountPaise: z
    .number({ error: "Type the amount, like 120." })
    .int({ error: "Amounts are whole paise." })
    .min(1, { error: "A dividend can't be ₹0." })
    .max(100_000_000, { error: `A dividend is at most ${formatRupees(100_000_000)}.` }),
  note,
});
const idInput = z.object({ id });
const searchInput = z.object({ query: z.string().trim().max(40, { error: "Search with fewer characters." }) });

const isFuture = (on: string, deps: InvestChangeDeps) => on > istDay(deps.now().getTime());

function oversoldError(oversold: Oversold, what: string): string {
  const shares = (n: number) => `${n.toLocaleString("en-IN")} share${n === 1 ? "" : "s"}`;
  return `${what}: on ${formatShortDay(oversold.day)} you'd have held ${shares(oversold.held)} of ${oversold.symbol}, and the sell that day is of ${shares(oversold.selling)}.`;
}

/** The holdings with `change` made, or why it would sell more than was held. */
function checkHistory(history: History, change: { trades?: Trade[]; actions?: CorporateAction[] }, what: string): Change | null {
  const replayed = replay(change.trades ?? history.trades, change.actions ?? history.actions);
  return replayed.ok ? null : { ok: false, error: oversoldError(replayed.oversold, what) };
}

async function knownSymbol(value: string, deps: InvestChangeDeps): Promise<{ ok: true; info: SymbolInfo } | { ok: false; error: string }> {
  const found = await deps.writes.symbol(value);
  if (!found.ok) return found;
  return found.info ? { ok: true, info: found.info } : { ok: false, error: UNKNOWN_SYMBOL(value) };
}

/** NSE's symbols for the trade form's search, by symbol or name. */
export async function searchSymbols(input: unknown, deps: InvestChangeDeps): Promise<{ ok: true; rows: SymbolInfo[] } | { ok: false; error: string }> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = searchInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? FALLBACK };
  if (parsed.data.query === "") return { ok: true, rows: [] };
  return deps.writes.searchSymbols(parsed.data.query, SEARCH_LIMIT);
}

/** A buy or a sell, new or changed: of a real symbol, on a day that's come, never selling more than was held. */
export async function saveTrade(input: unknown, deps: InvestChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = tradeInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const trade = parsed.data;
  if (isFuture(trade.day, deps)) return { ok: false, error: FUTURE_DAY };
  const known = await knownSymbol(trade.symbol, deps);
  if (!known.ok) return known;
  if (trade.loanId !== null) {
    const found = await deps.writes.loanMove(trade.loanId);
    if (!found.ok) return found;
    if (!found.move || found.move.kind !== "borrowed" || found.move.purpose !== "investing") {
      return { ok: false, error: "That isn't a family-loan borrowing for investing." };
    }
  }
  const history = await deps.writes.history();
  if (!history.ok) return history;
  const kept = history.trades.find((each) => each.id === trade.id);
  const createdAt = trade.createdAt ?? kept?.createdAt ?? deps.now().getTime();
  const changed: Trade = { ...trade, createdAt };
  const refused = checkHistory(history, { trades: [...history.trades.filter((each) => each.id !== trade.id), changed] }, "That's more than you held");
  if (refused) return refused;
  const row = {
    id: trade.id,
    day: trade.day,
    symbol: trade.symbol,
    side: trade.side,
    quantity: trade.quantity,
    price_paise: trade.pricePaise,
    charges_paise: trade.chargesPaise,
    note: trade.note,
    loan_id: trade.loanId,
    updated_at: deps.now().toISOString(),
    ...(trade.createdAt === undefined ? {} : { created_at: new Date(trade.createdAt).toISOString() }),
  };
  return settle(await deps.writes.upsertTrade(row), TAG);
}

export async function deleteTrade(input: unknown, deps: InvestChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = idInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const history = await deps.writes.history();
  if (!history.ok) return history;
  const refused = checkHistory(history, { trades: history.trades.filter((each) => each.id !== parsed.data.id) }, "Without it, a later sell is more than you held");
  if (refused) return refused;
  return settle(await deps.writes.deleteTrade(parsed.data.id), TAG);
}

/** A split or bonus issue, new or changed: later sells must still fit in what was held. */
export async function saveAction(input: unknown, deps: InvestChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = actionInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const action = parsed.data;
  if (isFuture(action.day, deps)) return { ok: false, error: FUTURE_DAY };
  const known = await knownSymbol(action.symbol, deps);
  if (!known.ok) return known;
  const history = await deps.writes.history();
  if (!history.ok) return history;
  const refused = checkHistory(history, { actions: [...history.actions.filter((each) => each.id !== action.id), action] }, "With it, a later sell is more than you held");
  if (refused) return refused;
  const row = { id: action.id, symbol: action.symbol, day: action.day, kind: action.kind, per_held: action.perHeld, new_shares: action.newShares, note: action.note, updated_at: deps.now().toISOString() };
  const explain = (constraint: string) => (constraint === "mn_corporate_actions_once" ? `${action.symbol} has a ${action.kind} on that day already.` : null);
  return settle(await deps.writes.upsertAction(row), TAG, explain);
}

export async function deleteAction(input: unknown, deps: InvestChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = idInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const history = await deps.writes.history();
  if (!history.ok) return history;
  const refused = checkHistory(history, { actions: history.actions.filter((each) => each.id !== parsed.data.id) }, "Without it, a later sell is more than you held");
  if (refused) return refused;
  return settle(await deps.writes.deleteAction(parsed.data.id), TAG);
}

/** A dividend received, new or changed. */
export async function saveDividend(input: unknown, deps: InvestChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = dividendInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const dividend = parsed.data;
  if (isFuture(dividend.day, deps)) return { ok: false, error: FUTURE_DAY };
  const known = await knownSymbol(dividend.symbol, deps);
  if (!known.ok) return known;
  const row = { id: dividend.id, symbol: dividend.symbol, day: dividend.day, amount_paise: dividend.amountPaise, note: dividend.note, updated_at: deps.now().toISOString() };
  return settle(await deps.writes.upsertDividend(row), TAG);
}

export async function deleteDividend(input: unknown, deps: InvestChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = idInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  return settle(await deps.writes.deleteDividend(parsed.data.id), TAG);
}
