import { formatRupees, parsePaise } from "./amount";
import { MAX_AMOUNT_PAISE, MAX_LINE_ENTRIES, MAX_REMARKS } from "./model";

/*
 * Money's one-line entry (docs/MONEY.md). A number starts an entry and the
 * words after it are what it was: "50 ice cream hall 2 canteen" is ₹50
 * "ice cream hall" and ₹2 "canteen". A line with one amount may also put it
 * last: "canteen 50". The preview shows the split before anything is logged.
 */

export interface LineEntry {
  amountPaise: number;
  /** What it was, as typed. Empty only where the line's kind allows no words (an allowance). */
  text: string;
}

export type LineParse = { ok: true; entries: LineEntry[] } | { ok: false; error: string };

export const EMPTY_LINE = "Type an amount and what it was, like 50 canteen.";

function amountError(paise: number): string | null {
  if (paise === 0) return "An amount can't be ₹0.";
  if (paise > MAX_AMOUNT_PAISE) return `${formatRupees(Math.min(paise, 1e15))} is over the ${formatRupees(MAX_AMOUNT_PAISE)} limit.`;
  return null;
}

/** A currency mark written apart from its amount ("rs 50", "₹ 50", "50 rs") joined to it, so it reads as one. */
function joinCurrency(line: string): string {
  return line.replace(/(^|\s)(₹|rs\.?|inr)\s+(?=\d)/gi, "$1$2").replace(/(\d)\s+(₹|rs\.?|inr|\/-)(?=\s|$)/gi, "$1$2");
}

/** Splits a line at each amount; words before the first amount come back as `lead`. */
function split(line: string): { lead: string[]; entries: { amountPaise: number; words: string[] }[] } {
  const lead: string[] = [];
  const entries: { amountPaise: number; words: string[] }[] = [];
  for (const token of joinCurrency(line.trim()).split(/\s+/).filter(Boolean)) {
    const paise = parsePaise(token);
    const current = entries.at(-1);
    if (paise !== null) entries.push({ amountPaise: paise, words: [] });
    else if (current) current.words.push(token);
    else lead.push(token);
  }
  return { lead, entries };
}

/**
 * Expenses from a line: one or more, each an amount and what it was. Every
 * entry needs words, as the month view lists them by what they were.
 */
export function parseSpendLine(line: string): LineParse {
  const { lead, entries } = split(line);
  if (entries.length === 0) return { ok: false, error: lead.length === 0 ? EMPTY_LINE : "Add the amount, like 50 canteen." };
  let found = entries;
  if (lead.length > 0) {
    // "canteen 50": one amount, last.
    const single = entries.length === 1 && entries[0]?.words.length === 0;
    if (!single) return { ok: false, error: "Start with an amount, like 50 canteen." };
    found = [{ amountPaise: entries[0]?.amountPaise ?? 0, words: lead }];
  }
  if (found.length > MAX_LINE_ENTRIES) return { ok: false, error: `One line logs at most ${MAX_LINE_ENTRIES} expenses.` };
  const result: LineEntry[] = [];
  for (const entry of found) {
    const refused = amountError(entry.amountPaise);
    if (refused) return { ok: false, error: refused };
    const text = entry.words.join(" ");
    if (text === "") return { ok: false, error: `Say what ${formatRupees(entry.amountPaise)} was for, like ${formatRupees(entry.amountPaise).slice(1)} canteen.` };
    if (text.length > MAX_REMARKS) return { ok: false, error: `“${text.slice(0, 24)}…” is over ${MAX_REMARKS} characters.` };
    result.push({ amountPaise: entry.amountPaise, text });
  }
  return { ok: true, entries: result };
}

/**
 * One amount and its words, in either order: a credit ("500 for movie
 * ticket", where a leading "for" is dropped), an allowance or a loan
 * movement. `wordsNeeded` says whether it must have words.
 */
export function parseAmountLine(line: string, wordsNeeded: boolean): { ok: true; entry: LineEntry } | { ok: false; error: string } {
  const { lead, entries } = split(line);
  if (entries.length === 0) return { ok: false, error: lead.length === 0 ? "Type an amount, like 500." : "Add the amount, like 500." };
  if (entries.length > 1) return { ok: false, error: "This takes one amount at a time." };
  const [only] = entries;
  if (!only) return { ok: false, error: "Type an amount, like 500." };
  if (lead.length > 0 && only.words.length > 0) return { ok: false, error: "Put the amount first, like 500 for movie ticket." };
  const refused = amountError(only.amountPaise);
  if (refused) return { ok: false, error: refused };
  const words = lead.length > 0 ? lead : only.words;
  const text = (words[0]?.toLowerCase() === "for" ? words.slice(1) : words).join(" ");
  if (wordsNeeded && text === "") return { ok: false, error: `Say what ${formatRupees(only.amountPaise)} was for, like 500 for movie ticket.` };
  if (text.length > MAX_REMARKS) return { ok: false, error: `That's over ${MAX_REMARKS} characters.` };
  return { ok: true, entry: { amountPaise: only.amountPaise, text } };
}
