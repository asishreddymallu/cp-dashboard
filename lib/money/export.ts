import { formatDay, istDay } from "@/lib/date";
import { paiseDecimal } from "./amount";
import { investmentsSheet } from "./invest/export-sheet";
import type { Portfolio } from "./invest/model";
import { FIRST_YEAR, KIND_NAMES, PURPOSE_NAMES, type Ledger } from "./model";
import { outstanding } from "./stats";
import { blank, date, money, text, writeXlsx, XLSX_TYPE, type Sheet } from "./xlsx";

/*
 * Money's Excel download (docs/MONEY.md): a month, a year, or everything.
 *  1. Spending: Date, Category, Need/Want/Father, Remarks, Amount, the old
 *     monthly sheets' columns in their order.
 *  2. Credits: Date, Reason, Amount, and the expense it repays.
 *  3. Allowance: Date, Amount, Note.
 *  4. Family loan: Date, Borrowed, Repaid, Purpose, Note, and the running
 *     Outstanding, from a "Brought forward" row when earlier movements count.
 *  5. Investments (round 2): the period's trades, dividends, splits and
 *     bonus issues, then the holdings at the period's end.
 * Each row belongs by its own day. Dates are India-time days, written as dates.
 */

export type ExportScope = { kind: "month"; month: string } | { kind: "year"; year: number } | { kind: "all" };

/** The scope an export link asks for: ?month=2027-01, ?year=2027 or ?all=1; null when it names none it can read. */
export function exportScope(params: URLSearchParams, today: string): ExportScope | null {
  const month = params.get("month");
  const year = params.get("year");
  if (month !== null) {
    const real = /^\d{4}-(?:0[1-9]|1[0-2])$/.test(month) && Number(month.slice(0, 4)) >= FIRST_YEAR && month <= today.slice(0, 7);
    return real ? { kind: "month", month } : null;
  }
  if (year !== null) {
    const number = Number(year);
    return /^\d{4}$/.test(year) && number >= FIRST_YEAR && number <= Number(today.slice(0, 4)) ? { kind: "year", year: number } : null;
  }
  return params.get("all") === "1" ? { kind: "all" } : null;
}

const prefix = (scope: ExportScope): string => (scope.kind === "month" ? scope.month : scope.kind === "year" ? String(scope.year) : "");
const inScope = (scope: ExportScope) => (day: string) => day.startsWith(prefix(scope));

/** "kernel-money-2027-01.xlsx", "kernel-money-2027.xlsx", or "kernel-money-all-2027-01-05.xlsx". */
export function exportFileName(scope: ExportScope, today: string): string {
  return `kernel-money-${scope.kind === "all" ? `all-${today}` : prefix(scope)}.xlsx`;
}

/** The last day a scope covers, no later than today: the Investments sheet's holdings are as of it. */
export function scopeEnd(scope: ExportScope, today: string): string {
  const lastOfMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  const end = scope.kind === "all" ? today : scope.kind === "year" ? `${scope.year}-12-31` : lastOfMonth(Number(scope.month.slice(0, 4)), Number(scope.month.slice(5, 7)));
  return end < today ? end : today;
}

/** The workbook's sheets for `scope`: four, and Investments when the portfolio's given. */
export function moneySheets(ledger: Ledger, scope: ExportScope, invest?: { portfolio: Portfolio; now: number }): Sheet[] {
  const within = inScope(scope);
  const names = new Map(ledger.categories.map((category) => [category.id, category.name]));
  const expenses = new Map(ledger.spends.map((spend) => [spend.id, spend]));
  const optional = (value: string | null) => (value === null || value === "" ? blank : text(value));

  const spending: Sheet = {
    name: "Spending",
    columns: [
      { header: "Date", width: 12 },
      { header: "Category", width: 18 },
      { header: "Need/Want/Father", width: 17 },
      { header: "Remarks", width: 36 },
      { header: "Amount", width: 14 },
    ],
    rows: ledger.spends
      .filter((spend) => within(spend.day))
      .map((spend) => [
        date(spend.day),
        optional(spend.categoryId === null ? null : (names.get(spend.categoryId) ?? null)),
        text(KIND_NAMES[spend.kind]),
        text(spend.remarks),
        money(paiseDecimal(spend.amountPaise)),
      ]),
  };

  const credits: Sheet = {
    name: "Credits",
    columns: [
      { header: "Date", width: 12 },
      { header: "Reason", width: 30 },
      { header: "Amount", width: 14 },
      { header: "Repays", width: 36 },
    ],
    rows: ledger.credits
      .filter((credit) => within(credit.day))
      .map((credit) => {
        const repays = credit.repaysId === null ? undefined : expenses.get(credit.repaysId);
        return [date(credit.day), text(credit.reason), money(paiseDecimal(credit.amountPaise)), repays ? text(`${repays.remarks} (${formatDay(repays.day)})`) : blank];
      }),
  };

  const allowance: Sheet = {
    name: "Allowance",
    columns: [
      { header: "Date", width: 12 },
      { header: "Amount", width: 14 },
      { header: "Note", width: 30 },
    ],
    rows: ledger.allowances.filter((row) => within(row.day)).map((row) => [date(row.day), money(paiseDecimal(row.amountPaise)), optional(row.note)]),
  };

  const sheets = [spending, credits, allowance, loanSheet(ledger, scope)];
  if (!invest) return sheets;
  const endDay = scopeEnd(scope, istDay(invest.now));
  return [...sheets, investmentsSheet(invest.portfolio, { within, endDay }, invest.now)];
}

function loanSheet(ledger: Ledger, scope: ExportScope): Sheet {
  const within = inScope(scope);
  const before = ledger.loan.filter((move) => move.day < (scope.kind === "all" ? "" : prefix(scope)));
  let owed = outstanding(before);
  const opening = before.length > 0 ? [[blank, blank, blank, blank, text("Brought forward"), money(paiseDecimal(owed))]] : [];
  const rows = ledger.loan
    .filter((move) => within(move.day))
    .map((move) => {
      owed += move.kind === "borrowed" ? move.amountPaise : -move.amountPaise;
      const amount = money(paiseDecimal(move.amountPaise));
      return [
        date(move.day),
        move.kind === "borrowed" ? amount : blank,
        move.kind === "repaid" ? amount : blank,
        move.purpose === null ? blank : text(PURPOSE_NAMES[move.purpose]),
        move.note === null ? blank : text(move.note),
        money(paiseDecimal(owed)),
      ];
    });
  return {
    name: "Family loan",
    columns: [
      { header: "Date", width: 12 },
      { header: "Borrowed", width: 14 },
      { header: "Repaid", width: 14 },
      { header: "Purpose", width: 11 },
      { header: "Note", width: 30 },
      { header: "Outstanding", width: 14 },
    ],
    rows: [...opening, ...rows],
  };
}

export interface ExportDeps {
  isOwner: () => Promise<boolean>;
  readLedger: () => Promise<{ ok: true; data: Ledger } | { ok: false; error: string }>;
  readPortfolio: () => Promise<{ ok: true; data: Portfolio } | { ok: false; error: string }>;
  now: () => number;
}

/** The download's reply: the .xlsx, or why there isn't one. Never cached: it's your money. */
export async function exportMoney(params: URLSearchParams, deps: ExportDeps): Promise<Response> {
  const headers = { "cache-control": "private, no-store" };
  if (!(await deps.isOwner())) return new Response("You're signed out. Sign in again to download your money.", { status: 401, headers });
  const today = istDay(deps.now());
  const scope = exportScope(params, today);
  if (scope === null) return new Response("Ask for ?month=2027-01, ?year=2027 or ?all=1, up to this month.", { status: 400, headers });
  const [ledger, portfolio] = await Promise.all([deps.readLedger(), deps.readPortfolio()]);
  if (!ledger.ok) return new Response(`Couldn't read your money: ${ledger.error}`, { status: 502, headers });
  if (!portfolio.ok) return new Response(`Couldn't read your investments: ${portfolio.error}`, { status: 502, headers });
  const bytes = writeXlsx(moneySheets(ledger.data, scope, { portfolio: portfolio.data, now: deps.now() }));
  return new Response(new Blob([bytes.slice().buffer], { type: XLSX_TYPE }), {
    headers: { ...headers, "content-type": XLSX_TYPE, "content-disposition": `attachment; filename="${exportFileName(scope, today)}"` },
  });
}
