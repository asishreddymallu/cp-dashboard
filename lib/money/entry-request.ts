import { formatRupees } from "./amount";
import { draftSpends, type DraftOverride, type EntryMode, type SpendDraft } from "./entry";
import type { Category, Kind, Purpose } from "./model";
import { parseAmountLine, parseSpendLine } from "./parse";

/*
 * What quick entry sends for a tab's line (docs/MONEY.md), worked out apart
 * from the dialog so it's tested: the change to call, its input, and the
 * words that confirm it. Ids are made when the dialog opens, so pressing
 * Log again after a failure writes the same rows.
 */

export interface EntryForm {
  line: string;
  day: string;
  kind: Kind | null;
  overrides: Readonly<Record<number, DraftOverride>>;
  /** The expense a credit repays, or "" for none. */
  repaysId: string;
  purpose: Purpose | null;
  /** One id per row the line may log, at most 20. */
  ids: readonly string[];
}

export type EntryAction = "logSpends" | "saveCredit" | "saveAllowance" | "saveLoanMove";

/** The field to send focus to when something's missing. */
export type EntryFocus = "line" | "kind" | "purpose";

export type EntryRequest =
  | { ok: true; action: EntryAction; input: unknown; logged: string }
  | { ok: false; error: string; focus: EntryFocus };

const total = (drafts: readonly SpendDraft[]) => drafts.reduce((sum, draft) => sum + draft.amountPaise, 0);

function spendRequest(form: EntryForm, tag: (remarks: string) => string | null, categories: readonly Category[]): EntryRequest {
  const parsed = parseSpendLine(form.line);
  if (!parsed.ok) return { ok: false, error: parsed.error, focus: "line" };
  const drafts = draftSpends(parsed.entries, form.kind, form.overrides, tag, categories);
  if (drafts.some((draft) => draft.kind === null)) return { ok: false, error: "Pick Need, Want or Father.", focus: "kind" };
  const spends = drafts.map((draft, index) => ({ id: form.ids[index], day: form.day, ...draft }));
  const count = drafts.length === 1 ? `“${drafts[0]?.remarks}”` : `${drafts.length} expenses`;
  return { ok: true, action: "logSpends", input: { spends }, logged: `Logged ${formatRupees(total(drafts))}: ${count}.` };
}

/** The change a tab's line makes, or why it can't yet. */
export function entryRequest(mode: EntryMode, form: EntryForm, tag: (remarks: string) => string | null, categories: readonly Category[]): EntryRequest {
  if (mode === "spend") return spendRequest(form, tag, categories);
  const parsed = parseAmountLine(form.line, mode === "credit");
  if (!parsed.ok) return { ok: false, error: parsed.error, focus: "line" };
  const { amountPaise, text } = parsed.entry;
  const base = { id: form.ids[0], day: form.day, amountPaise };
  const amount = formatRupees(amountPaise);
  if (mode === "credit") {
    const input = { ...base, reason: text, repaysId: form.repaysId === "" ? null : form.repaysId };
    return { ok: true, action: "saveCredit", input, logged: form.repaysId === "" ? `Logged ${amount} in: “${text}”.` : `Logged ${amount} repaid.` };
  }
  if (mode === "allowance") {
    return { ok: true, action: "saveAllowance", input: { ...base, note: text === "" ? null : text }, logged: `Logged ${amount} allowance.` };
  }
  if (mode === "borrowed" && form.purpose === null) return { ok: false, error: "Say what it's for: investing or other.", focus: "purpose" };
  const input = { ...base, kind: mode, purpose: mode === "borrowed" ? form.purpose : null, note: text === "" ? null : text };
  return { ok: true, action: "saveLoanMove", input, logged: mode === "borrowed" ? `Logged ${amount} borrowed.` : `Logged ${amount} repaid to your parents.` };
}
