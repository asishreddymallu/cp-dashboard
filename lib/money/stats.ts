import type { Credit, Kind, Ledger, LoanMove, Spend } from "./model";

/*
 * What the month and year views and the family loan show (docs/MONEY.md),
 * in paise:
 *  - My spending is Need and Want, less what friends repaid against those
 *    expenses. A repayment counts in the expense's month, whenever it came.
 *  - Father's expenses are their own stat: never in my spending, never in Left.
 *  - Credits are money in that repays no expense.
 *  - Left is the month's allowance plus its credits, less my spending.
 *    Nothing carries forward.
 */

/** "2027-01": a month, as the pages and files name it. */
export type Month = string;

export interface MonthStats {
  month: Month;
  /** Need plus Want, net of repayments. */
  spent: number;
  need: number;
  want: number;
  father: number;
  /** Money in that repays no expense. */
  credits: number;
  /** What friends paid back against this month's expenses. */
  repaid: number;
  allowance: number;
  /** allowance + credits − spent; below zero when you spent more. */
  left: number;
  borrowed: number;
  repaidToFamily: number;
  /** Net spending (Need and Want) by category id; "" holds the untagged. */
  byCategory: ReadonlyMap<string, number>;
}

export const monthOf = (day: string): Month => day.slice(0, 7);

/** The months of `year`, "2027-01" to "2027-12". */
export function monthsOf(year: number): Month[] {
  return Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, "0")}`);
}

/** What friends repaid against each expense, by the expense's id. */
export function repaidByExpense(credits: readonly Credit[]): ReadonlyMap<string, number> {
  const repaid = new Map<string, number>();
  for (const credit of credits) {
    if (credit.repaysId !== null) repaid.set(credit.repaysId, (repaid.get(credit.repaysId) ?? 0) + credit.amountPaise);
  }
  return repaid;
}

/** An expense's amount less what was repaid against it; never below zero. */
export function netOf(spend: Spend, repaid: ReadonlyMap<string, number>): number {
  return Math.max(0, spend.amountPaise - (repaid.get(spend.id) ?? 0));
}

const sum = (amounts: readonly number[]): number => amounts.reduce((total, amount) => total + amount, 0);

function loanIn(loan: readonly LoanMove[], month: Month, kind: LoanMove["kind"]): number {
  return sum(loan.filter((move) => move.kind === kind && monthOf(move.day) === month).map((move) => move.amountPaise));
}

/** One month's numbers from the whole ledger. */
export function monthStats(ledger: Ledger, month: Month, repaid = repaidByExpense(ledger.credits)): MonthStats {
  const spends = ledger.spends.filter((spend) => monthOf(spend.day) === month);
  const byKind = (kind: Kind, net: boolean) =>
    sum(spends.filter((spend) => spend.kind === kind).map((spend) => (net ? netOf(spend, repaid) : spend.amountPaise)));
  const need = byKind("need", true);
  const want = byKind("want", true);
  const credits = sum(ledger.credits.filter((credit) => credit.repaysId === null && monthOf(credit.day) === month).map((credit) => credit.amountPaise));
  const allowance = sum(ledger.allowances.filter((row) => monthOf(row.day) === month).map((row) => row.amountPaise));
  const mine = spends.filter((spend) => spend.kind !== "father");
  const byCategory = new Map<string, number>();
  for (const spend of mine) byCategory.set(spend.categoryId ?? "", (byCategory.get(spend.categoryId ?? "") ?? 0) + netOf(spend, repaid));
  return {
    month,
    spent: need + want,
    need,
    want,
    father: byKind("father", false),
    credits,
    repaid: sum(mine.map((spend) => spend.amountPaise - netOf(spend, repaid))),
    allowance,
    left: allowance + credits - need - want,
    borrowed: loanIn(ledger.loan, month, "borrowed"),
    repaidToFamily: loanIn(ledger.loan, month, "repaid"),
    byCategory,
  };
}

export interface YearStats {
  year: number;
  months: MonthStats[];
  total: Omit<MonthStats, "month">;
}

/** A year's twelve months and their totals. */
export function yearStats(ledger: Ledger, year: number): YearStats {
  const repaid = repaidByExpense(ledger.credits);
  const months = monthsOf(year).map((month) => monthStats(ledger, month, repaid));
  const total = (pick: (stats: MonthStats) => number) => sum(months.map(pick));
  const byCategory = new Map<string, number>();
  for (const month of months) for (const [id, amount] of month.byCategory) byCategory.set(id, (byCategory.get(id) ?? 0) + amount);
  return {
    year,
    months,
    total: {
      spent: total((m) => m.spent),
      need: total((m) => m.need),
      want: total((m) => m.want),
      father: total((m) => m.father),
      credits: total((m) => m.credits),
      repaid: total((m) => m.repaid),
      allowance: total((m) => m.allowance),
      left: total((m) => m.left),
      borrowed: total((m) => m.borrowed),
      repaidToFamily: total((m) => m.repaidToFamily),
      byCategory,
    },
  };
}

/** What you owe your parents on `day` (the whole loan when none): all borrowed less all repaid. */
export function outstanding(loan: readonly LoanMove[], day?: string): number {
  const upTo = day === undefined ? loan : loan.filter((move) => move.day <= day);
  return sum(upTo.map((move) => (move.kind === "borrowed" ? move.amountPaise : -move.amountPaise)));
}

/** The years from the first with Money to the latest: at least `current`. */
export function moneyYears(ledger: Ledger, first: number, current: number): number[] {
  const days = [...ledger.spends, ...ledger.credits, ...ledger.allowances, ...ledger.loan].map((row) => Number(row.day.slice(0, 4)));
  const last = Math.max(current, ...days);
  return Array.from({ length: last - first + 1 }, (_, index) => first + index);
}
