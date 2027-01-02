import { shiftDay } from "@/lib/date";
import type { QuickAddPress } from "@/lib/planner/quick-add-state";
import type { Category, Kind, Ledger } from "./model";
import { netOf, repaidByExpense } from "./stats";
import { normaliseRemarks, type TaggedRemark } from "./tagger";

/*
 * Money's quick entry (docs/MONEY.md): what the dialog reads when it opens,
 * the key that opens it, and the repayment it suggests. Shaped for the phone
 * app's quick entry too: one owner read, and the same parser and tagger.
 */

/** The browser event the Log buttons send, and the dialog listens for; its detail may name the tab. */
export const OPEN_MONEY_ENTRY = "kernel:money-entry";

/** Quick entry's tabs: what the line logs, and Trade (Investments), which has its own fields. */
export const ENTRY_MODES = ["spend", "credit", "allowance", "borrowed", "repaid", "trade"] as const;
export type EntryMode = (typeof ENTRY_MODES)[number];
/** The tabs that log one line. */
export type LineMode = Exclude<EntryMode, "trade">;
export const ENTRY_MODE_NAMES: Readonly<Record<EntryMode, string>> = {
  spend: "Spend",
  credit: "Credit",
  allowance: "Allowance",
  borrowed: "Borrowed",
  repaid: "Repaid",
  trade: "Trade",
};

/** The tab an open event names, or Spend. */
export function entryModeOf(detail: unknown): EntryMode {
  return ENTRY_MODES.find((mode) => mode === detail) ?? "spend";
}

/** m, alone, outside any field and with no dialog open: q stays the Planner's quick add. */
export function opensMoneyEntry(press: QuickAddPress & { dialogOpen: boolean }): boolean {
  return (
    press.key === "m" &&
    !press.ctrlKey &&
    !press.metaKey &&
    !press.altKey &&
    !press.shiftKey &&
    !press.repeat &&
    !press.defaultPrevented &&
    !press.typing &&
    !press.dialogOpen
  );
}

/** An expense a friend's repayment can name: yours (Need or Want), recent, with something left to repay. */
export interface Repayable {
  id: string;
  day: string;
  remarks: string;
  amountPaise: number;
  leftPaise: number;
}

export interface EntryData {
  categories: Category[];
  history: TaggedRemark[];
  repayable: Repayable[];
}

/** How far back a repayment can reach in the picker: friends pay back within weeks. */
const REPAY_DAYS = 90;
const REPAY_LIMIT = 40;

/** What quick entry needs from the ledger on `today`. */
export function entryData(ledger: Ledger, today: string): EntryData {
  const repaid = repaidByExpense(ledger.credits);
  const since = shiftDay(today, -REPAY_DAYS);
  const mine = (kind: Kind) => kind !== "father";
  const repayable = ledger.spends
    .filter((spend) => mine(spend.kind) && spend.day >= since && netOf(spend, repaid) > 0)
    .map((spend) => ({ id: spend.id, day: spend.day, remarks: spend.remarks, amountPaise: spend.amountPaise, leftPaise: netOf(spend, repaid) }))
    .sort((a, b) => b.day.localeCompare(a.day))
    .slice(0, REPAY_LIMIT);
  const history = ledger.spends.flatMap((spend) =>
    spend.categoryId === null || spend.categoryBy === null
      ? []
      : [{ remarks: spend.remarks, categoryId: spend.categoryId, categoryBy: spend.categoryBy, day: spend.day }],
  );
  return { categories: ledger.categories, history, repayable };
}

/** What you changed on one previewed expense: its category as typed (empty: none), or its kind. */
export interface DraftOverride {
  category?: string;
  kind?: Kind;
}

/** A previewed expense, as logSpends takes it (less its id and day). */
export interface SpendDraft {
  amountPaise: number;
  remarks: string;
  kind: Kind | null;
  /** A category by name, or none. */
  category: string | null;
  categoryBy: "you" | "guess";
}

/**
 * The line's expenses as the preview shows them: each with the tagger's
 * guess, unless you typed a category, and the line's kind unless you
 * changed that expense's own.
 */
export function draftSpends(
  entries: readonly { amountPaise: number; text: string }[],
  kind: Kind | null,
  overrides: Readonly<Record<number, DraftOverride>>,
  tag: (remarks: string) => string | null,
  categories: readonly Category[],
): SpendDraft[] {
  const names = new Map(categories.map((category) => [category.id, category.name]));
  return entries.map((entry, index) => {
    const override = overrides[index] ?? {};
    const typed = override.category?.trim();
    const guessed = typed === undefined ? (names.get(tag(entry.text) ?? "") ?? null) : null;
    return {
      amountPaise: entry.amountPaise,
      remarks: entry.text,
      kind: override.kind ?? kind,
      category: typed === undefined ? guessed : typed === "" ? null : typed,
      categoryBy: typed === undefined ? "guess" : "you",
    };
  });
}

/** The expense a credit's reason most likely repays ("Rahul for zing" → "zing dinner"), newest first on a tie; null with no shared word. */
export function suggestRepay(reason: string, repayable: readonly Repayable[]): string | null {
  const said = new Set(normaliseRemarks(reason).split(" ").filter((word) => word.length >= 3));
  if (said.size === 0) return null;
  let best: { id: string; shared: number } | null = null;
  for (const expense of repayable) {
    const shared = normaliseRemarks(expense.remarks)
      .split(" ")
      .filter((word) => said.has(word)).length;
    if (shared > 0 && (best === null || shared > best.shared)) best = { id: expense.id, shared };
  }
  return best?.id ?? null;
}
