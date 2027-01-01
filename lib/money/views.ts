import { parsePaise } from "./amount";
import { FIRST_YEAR, type Category, type CategoryBy, type Credit, type Kind, type Purpose, type Spend } from "./model";
import { monthOf, type Month } from "./stats";

/*
 * What the Spending and Family loan pages show, worked out apart from them
 * (docs/MONEY.md): which month or year the address asks for, a month's
 * expenses by day, its categories, and the edit forms' fields read back.
 */

export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/** "January 2027" for "2027-01". */
export function monthTitle(month: Month): string {
  return `${MONTH_NAMES[Number(month.slice(5, 7)) - 1] ?? ""} ${month.slice(0, 4)}`;
}

/** "2027-01" from the address, when it's a real month from Money's first year to `current`'s; else null. */
export function monthParam(text: string | undefined, current: Month): Month | null {
  if (text === undefined || !/^\d{4}-(?:0[1-9]|1[0-2])$/.test(text)) return null;
  return Number(text.slice(0, 4)) >= FIRST_YEAR && text <= current ? text : null;
}

/** ?year=2027, when it's Money's first year to this one; else this year. */
export function yearParam(text: string | string[] | undefined, current: number): number {
  const year = Number(Array.isArray(text) ? text[0] : text);
  return Number.isInteger(year) && year >= FIRST_YEAR && year <= current ? year : current;
}

/** Every month from Money's first (January of its first year) to `current`, newest first. */
export function monthsSoFar(current: Month): Month[] {
  const months: Month[] = [];
  for (let month = `${FIRST_YEAR}-01`; month <= current; month = shiftMonth(month, 1)) months.push(month);
  return months.toReversed();
}

/** The month `delta` months from `month`. */
export function shiftMonth(month: Month, delta: number): Month {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

export interface DayGroup {
  day: string;
  spends: Spend[];
  /** The day's expenses, yours and Father's, before repayments. */
  totalPaise: number;
}

/** A month's expenses by day, newest day first; each day in the order they were logged. */
export function dayGroups(spends: readonly Spend[], month: Month): DayGroup[] {
  const byDay = new Map<string, Spend[]>();
  for (const spend of spends) {
    if (monthOf(spend.day) !== month) continue;
    byDay.set(spend.day, [...(byDay.get(spend.day) ?? []), spend]);
  }
  return [...byDay]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([day, rows]) => ({ day, spends: rows, totalPaise: rows.reduce((sum, spend) => sum + spend.amountPaise, 0) }));
}

export interface CategoryLine {
  id: string;
  name: string;
  amountPaise: number;
  /** Its share of the total, 0 to 100, one decimal. */
  percent: number;
}

/** Spending by category, biggest first; the untagged named "Untagged". Nothing spent: none. */
export function categoryLines(byCategory: ReadonlyMap<string, number>, categories: readonly Category[]): CategoryLine[] {
  const names = new Map(categories.map((category) => [category.id, category.name]));
  const total = [...byCategory.values()].reduce((sum, amount) => sum + amount, 0);
  if (total === 0) return [];
  return [...byCategory]
    .filter(([, amount]) => amount > 0)
    .map(([id, amountPaise]) => ({
      id,
      name: id === "" ? "Untagged" : (names.get(id) ?? "Deleted category"),
      amountPaise,
      percent: Math.round((amountPaise * 1000) / total) / 10,
    }))
    .sort((a, b) => b.amountPaise - a.amountPaise || a.name.localeCompare(b.name));
}

/** How many expenses each category has, for the Categories page. */
export function categoryUse(spends: readonly Spend[]): ReadonlyMap<string, number> {
  const use = new Map<string, number>();
  for (const spend of spends) if (spend.categoryId !== null) use.set(spend.categoryId, (use.get(spend.categoryId) ?? 0) + 1);
  return use;
}

/** A month's credits: those in it, and the repayments of its expenses made later, each once. */
export function monthCredits(credits: readonly Credit[], spends: readonly Spend[], month: Month): Credit[] {
  const expenses = new Set(spends.filter((spend) => monthOf(spend.day) === month).map((spend) => spend.id));
  return credits
    .filter((credit) => monthOf(credit.day) === month || (credit.repaysId !== null && expenses.has(credit.repaysId)))
    .sort((a, b) => b.day.localeCompare(a.day));
}

/** An edit form's fields, as typed. */
export interface RowFields {
  amount: string;
  text: string;
  day: string;
}

type Read<T> = { ok: true; input: T } | { ok: false; error: string };

function amountOf(text: string): Read<number> {
  const paise = parsePaise(text);
  if (paise === null) return { ok: false, error: "Type an amount, like 50 or 12.50." };
  return { ok: true, input: paise };
}

/**
 * An expense's edit form read back, for saveSpend, the category by name. A
 * category you typed or changed is yours; one left as the tagger guessed it
 * stays a guess, so fixing only the amount doesn't teach the tagger.
 */
export function spendEdit(
  id: string,
  fields: RowFields & { kind: Kind; category: string },
  saved: { category: string | null; categoryBy: CategoryBy | null },
): Read<unknown> {
  const amount = amountOf(fields.amount);
  if (!amount.ok) return amount;
  const category = fields.category.trim();
  const unchanged = saved.categoryBy === "guess" && saved.category !== null && category.toLowerCase() === saved.category.toLowerCase();
  return {
    ok: true,
    input: {
      id,
      day: fields.day,
      amountPaise: amount.input,
      remarks: fields.text,
      kind: fields.kind,
      category: category === "" ? null : category,
      categoryBy: unchanged ? "guess" : "you",
    },
  };
}

/** A credit's edit form read back, for saveCredit. */
export function creditEdit(id: string, fields: RowFields & { repaysId: string }): Read<unknown> {
  const amount = amountOf(fields.amount);
  if (!amount.ok) return amount;
  return { ok: true, input: { id, day: fields.day, amountPaise: amount.input, reason: fields.text, repaysId: fields.repaysId === "" ? null : fields.repaysId } };
}

/** An allowance's or a loan movement's edit form read back: the words as its note, a blank as none. */
export function noteEdit(id: string, fields: RowFields, loan?: { kind: "borrowed" | "repaid"; purpose: Purpose | null }): Read<unknown> {
  const amount = amountOf(fields.amount);
  if (!amount.ok) return amount;
  const note = fields.text.trim() === "" ? null : fields.text;
  return { ok: true, input: { id, day: fields.day, amountPaise: amount.input, note, ...(loan ?? {}) } };
}
