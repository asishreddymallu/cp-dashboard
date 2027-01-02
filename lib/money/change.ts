import { z } from "zod";
import { dayText, invalid, optionalText, settle, type Change } from "@/lib/change-result";
import { istDay } from "@/lib/date";
import { formatRupees } from "./amount";
import { CATEGORY_BY, KINDS, LOAN_KINDS, MAX_AMOUNT_PAISE, MAX_CATEGORY_NAME, MAX_LINE_ENTRIES, MAX_REMARKS, PURPOSES } from "./model";
import type { MoneyWrites } from "./store";

/*
 * Money's changes (docs/MONEY.md). Each checks the owner and validates its
 * input first; the writes use the secret key. The server enforces what the
 * tables can't: no future days, no repaying a Father expense, repayments no
 * more than the expense, and the family loan never repaid past what's owed.
 * Ids are made where a row is typed, so a retry or an Undo writes the same row.
 */

export interface MoneyChangeDeps {
  isOwner: () => Promise<boolean>;
  writes: MoneyWrites;
  now: () => Date;
}

const TAG = "[money]";
const SIGNED_OUT = "You're signed out. Sign in again to change your money.";
const FALLBACK = "That isn't something Money can save.";
export const FUTURE_DAY = "That day hasn't come yet: log it on the day.";
const NOT_THERE = "It isn't there any more: reload the page.";

const id = z.uuid({ error: "That isn't a row here." });
const paise = z
  .number({ error: "Type an amount, like 50." })
  .int({ error: "Amounts are whole paise." })
  .min(1, { error: "An amount can't be ₹0." })
  .max(MAX_AMOUNT_PAISE, { error: `An amount is at most ${formatRupees(MAX_AMOUNT_PAISE)}.` });
const day = dayText("That isn't a day.");
const words = (what: string) =>
  z.string().trim().min(1, { error: `Say what ${what} was.` }).max(MAX_REMARKS, { error: `That's over ${MAX_REMARKS} characters.` });
const categoryName = z
  .string()
  .trim()
  .min(1, { error: "A category needs a name." })
  .max(MAX_CATEGORY_NAME, { error: `A category name is at most ${MAX_CATEGORY_NAME} characters.` });
const note = optionalText(MAX_REMARKS, `A note is at most ${MAX_REMARKS} characters.`);

const spendInput = z.object({
  id,
  day,
  amountPaise: paise,
  remarks: words("it"),
  kind: z.enum(KINDS, { error: "An expense is Need, Want or Father." }),
  /** A category by name: yours in any case, or a new one. None: untagged. */
  category: categoryName.nullable(),
  categoryBy: z.enum(CATEGORY_BY, { error: "That isn't who chose the category." }),
});
const logInput = z.object({
  spends: z.array(spendInput).min(1, { error: "Nothing to log." }).max(MAX_LINE_ENTRIES, { error: `Log at most ${MAX_LINE_ENTRIES} at once.` }),
});
const creditInput = z.object({ id, day, amountPaise: paise, reason: words("it"), repaysId: id.nullable() });
const allowanceInput = z.object({ id, day, amountPaise: paise, note });
const loanInput = z
  .object({
    id,
    day,
    kind: z.enum(LOAN_KINDS, { error: "The loan is borrowed or repaid." }),
    amountPaise: paise,
    purpose: z.enum(PURPOSES, { error: "A borrowing is for investing or other." }).nullable(),
    note,
  })
  .refine((move) => (move.kind === "borrowed") === (move.purpose !== null), { error: "Say what a borrowing was for; a repayment has no purpose." });
const idInput = z.object({ id });
const renameInput = z.object({ id, name: categoryName });
const mergeInput = z.object({ from: id, into: id }).refine((merge) => merge.from !== merge.into, { error: "Pick another category to merge into." });

const isFuture = (on: string, deps: MoneyChangeDeps) => on > istDay(deps.now().getTime());

const categoryClash = (name: string) => (constraint: string) =>
  constraint === "mn_categories_name" ? `You have a category called “${name}” already.` : null;
const repaidClash = (constraint: string) =>
  constraint === "mn_credits_repays_id_fkey" ? "Friends repaid part of this: delete or unlink that repayment first." : null;

/** Each category name's id, adding the ones you don't have: names match in any case. */
async function categoryIds(names: readonly string[], deps: MoneyChangeDeps): Promise<{ ok: true; ids: Map<string, string> } | { ok: false; error: string }> {
  const ids = new Map<string, string>();
  if (names.length === 0) return { ok: true, ids };
  const existing = await deps.writes.categories();
  if (!existing.ok) return existing;
  for (const row of existing.rows) ids.set(row.name.toLowerCase(), row.id);
  for (const name of new Set(names.map((each) => each.toLowerCase()))) {
    if (ids.has(name)) continue;
    const typed = names.find((each) => each.toLowerCase() === name) ?? name;
    const added = settle(await deps.writes.insertCategory(typed), TAG, categoryClash(typed));
    if (!added.ok) return added;
    ids.set(name, added.id);
  }
  return { ok: true, ids };
}

type SpendIn = z.infer<typeof spendInput>;

function spendRow(spend: SpendIn, ids: ReadonlyMap<string, string>, at: string) {
  const categoryId = spend.category === null ? null : (ids.get(spend.category.toLowerCase()) ?? null);
  return {
    id: spend.id,
    day: spend.day,
    amount_paise: spend.amountPaise,
    remarks: spend.remarks,
    kind: spend.kind,
    category_id: categoryId,
    category_by: categoryId === null ? null : spend.categoryBy,
    updated_at: at,
  };
}

/** New expenses, from one line: each with its amount, words, kind and category. Logging one twice writes it once. */
export async function logSpends(input: unknown, deps: MoneyChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = logInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const { spends } = parsed.data;
  if (spends.some((spend) => isFuture(spend.day, deps))) return { ok: false, error: FUTURE_DAY };
  const ids = await categoryIds(spends.flatMap((spend) => (spend.category === null ? [] : [spend.category])), deps);
  if (!ids.ok) return ids;
  const at = deps.now().toISOString();
  return settle(await deps.writes.insertSpends(spends.map((spend) => spendRow(spend, ids.ids, at))), TAG);
}

/** An expense changed: its repayments must still fit, and a repaid one can't become Father's. */
export async function saveSpend(input: unknown, deps: MoneyChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = spendInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const spend = parsed.data;
  if (isFuture(spend.day, deps)) return { ok: false, error: FUTURE_DAY };
  const found = await deps.writes.expense(spend.id);
  if (!found.ok) return found;
  if (!found.expense) return { ok: false, error: NOT_THERE };
  const repaid = found.expense.repayments.reduce((total, each) => total + each.amountPaise, 0);
  if (repaid > 0 && spend.kind === "father") return { ok: false, error: "Friends repaid part of this, so it can't be Father's." };
  if (repaid > spend.amountPaise) return { ok: false, error: `Friends repaid ${formatRupees(repaid)} of this: it can't be less than that.` };
  const ids = await categoryIds(spend.category === null ? [] : [spend.category], deps);
  if (!ids.ok) return ids;
  return settle(await deps.writes.updateSpend(spendRow(spend, ids.ids, deps.now().toISOString())), TAG);
}

export async function deleteSpend(input: unknown, deps: MoneyChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = idInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  return settle(await deps.writes.deleteSpend(parsed.data.id), TAG, repaidClash);
}

/** Money in, new or changed; a repayment must name an expense of yours that isn't Father's, and fit in what's left of it. */
export async function saveCredit(input: unknown, deps: MoneyChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = creditInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const credit = parsed.data;
  if (isFuture(credit.day, deps)) return { ok: false, error: FUTURE_DAY };
  if (credit.repaysId !== null) {
    const found = await deps.writes.expense(credit.repaysId);
    if (!found.ok) return found;
    const expense = found.expense;
    if (!expense) return { ok: false, error: "The expense it repays isn't there any more." };
    if (expense.kind === "father") return { ok: false, error: "Father's expenses aren't yours, so friends don't repay them here." };
    const others = expense.repayments.filter((each) => each.id !== credit.id).reduce((total, each) => total + each.amountPaise, 0);
    const room = expense.amountPaise - others;
    if (credit.amountPaise > room) {
      return { ok: false, error: `Only ${formatRupees(Math.max(0, room))} of “${expense.remarks}” is left to repay.` };
    }
  }
  const row = { id: credit.id, day: credit.day, amount_paise: credit.amountPaise, reason: credit.reason, repays_id: credit.repaysId, updated_at: deps.now().toISOString() };
  return settle(await deps.writes.upsertCredit(row), TAG);
}

export async function deleteCredit(input: unknown, deps: MoneyChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = idInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  return settle(await deps.writes.deleteCredit(parsed.data.id), TAG);
}

/** The allowance from your parents, new or changed. */
export async function saveAllowance(input: unknown, deps: MoneyChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = allowanceInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const allowance = parsed.data;
  if (isFuture(allowance.day, deps)) return { ok: false, error: FUTURE_DAY };
  const row = { id: allowance.id, day: allowance.day, amount_paise: allowance.amountPaise, note: allowance.note, updated_at: deps.now().toISOString() };
  return settle(await deps.writes.upsertAllowance(row), TAG);
}

export async function deleteAllowance(input: unknown, deps: MoneyChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = idInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  return settle(await deps.writes.deleteAllowance(parsed.data.id), TAG);
}

/** What would be owed with `change` made to the loan: `row` put in (new or changed), or `removing` taken out. */
async function owedAfter(deps: MoneyChangeDeps, change: { row?: { id: string; kind: string; amountPaise: number }; removing?: string }) {
  const moves = await deps.writes.loanMoves();
  if (!moves.ok) return moves;
  const skip = change.row?.id ?? change.removing;
  const kept = moves.rows.filter((move) => move.id !== skip).map((move) => ({ kind: move.kind, amountPaise: move.amount_paise }));
  const all = change.row ? [...kept, change.row] : kept;
  return { ok: true as const, owed: all.reduce((total, move) => total + (move.kind === "borrowed" ? move.amountPaise : -move.amountPaise), 0) };
}

const FUNDS_BUYS = "Buys on Investments say this borrowing paid for them: change those first.";
const OVERPAID = (owed: number) => `That's more than you owe: it would leave ${formatRupees(-owed)} repaid past the loan.`;

/** A family loan movement, new or changed: what's owed can't go below zero. */
export async function saveLoanMove(input: unknown, deps: MoneyChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = loanInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const move = parsed.data;
  if (isFuture(move.day, deps)) return { ok: false, error: FUTURE_DAY };
  const after = await owedAfter(deps, { row: move });
  if (!after.ok) return after;
  if (after.owed < 0) return { ok: false, error: OVERPAID(after.owed) };
  if (move.purpose !== "investing") {
    const funded = await deps.writes.fundedBuys(move.id);
    if (!funded.ok) return funded;
    if (funded.count > 0) return { ok: false, error: FUNDS_BUYS };
  }
  const row = { id: move.id, day: move.day, kind: move.kind, amount_paise: move.amountPaise, purpose: move.purpose, note: move.note, updated_at: deps.now().toISOString() };
  return settle(await deps.writes.upsertLoanMove(row), TAG);
}

export async function deleteLoanMove(input: unknown, deps: MoneyChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = idInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const after = await owedAfter(deps, { removing: parsed.data.id });
  if (!after.ok) return after;
  if (after.owed < 0) return { ok: false, error: "Without this borrowing, your repayments would be more than you owe: change those first." };
  const explain = (constraint: string) => (constraint === "mn_trades_loan_id_fkey" ? FUNDS_BUYS : null);
  return settle(await deps.writes.deleteLoanMove(parsed.data.id), TAG, explain);
}

export async function renameCategory(input: unknown, deps: MoneyChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = renameInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const { id: target, name } = parsed.data;
  return settle(await deps.writes.renameCategory(target, name, deps.now().toISOString()), TAG, categoryClash(name));
}

/** A category with no expenses: one with expenses is merged instead. */
export async function deleteCategory(input: unknown, deps: MoneyChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = idInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  const explain = (constraint: string) => (constraint === "mn_spends_category_id_fkey" ? "It has expenses: merge it into another category instead." : null);
  return settle(await deps.writes.deleteCategory(parsed.data.id), TAG, explain);
}

/** One category's expenses moved to another, and the first deleted: for duplicates. */
export async function mergeCategories(input: unknown, deps: MoneyChangeDeps): Promise<Change> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = mergeInput.safeParse(input);
  if (!parsed.success) return invalid(parsed.error, FALLBACK);
  return settle(await deps.writes.mergeCategories(parsed.data.from, parsed.data.into), TAG);
}
