import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseReason } from "@/lib/supabase/reason";
import { NO_SECRET_KEY, answer, first, type Found, type Written } from "@/lib/supabase/written";
import type { CategoryBy, Kind, LoanKind, Purpose } from "./model";

/*
 * Money's writes (mn_categories, mn_spends, mn_credits, mn_allowances,
 * mn_family_loan), made with the secret key after the owner check
 * (lib/money/change.ts), and the reads a change makes first.
 */

export interface SpendRow {
  id: string;
  day: string;
  amount_paise: number;
  remarks: string;
  kind: Kind;
  category_id: string | null;
  category_by: CategoryBy | null;
  updated_at: string;
}

export interface CreditRow {
  id: string;
  day: string;
  amount_paise: number;
  reason: string;
  repays_id: string | null;
  updated_at: string;
}

export interface AllowanceRow {
  id: string;
  day: string;
  amount_paise: number;
  note: string | null;
  updated_at: string;
}

export interface LoanRow {
  id: string;
  day: string;
  kind: LoanKind;
  amount_paise: number;
  purpose: Purpose | null;
  note: string | null;
  updated_at: string;
}

/** An expense as a repayment checks it: its amount and kind, and what's been repaid against it. */
export interface RepaidExpense {
  amountPaise: number;
  kind: Kind;
  remarks: string;
  /** Every repayment's amount, by the credit's id. */
  repayments: { id: string; amountPaise: number }[];
}

export interface MoneyWrites {
  categories(): Promise<Found<{ rows: { id: string; name: string }[] }>>;
  insertCategory(name: string): Promise<Written>;
  renameCategory(id: string, name: string, at: string): Promise<Written>;
  deleteCategory(id: string): Promise<Written>;
  /** Moves `from`'s expenses to `into` and deletes `from`, in one step. */
  mergeCategories(from: string, into: string): Promise<Written>;
  /** New expenses; one whose id is there already is left as it was, so a retry writes nothing twice. */
  insertSpends(rows: readonly SpendRow[]): Promise<Written>;
  updateSpend(row: SpendRow): Promise<Written>;
  deleteSpend(id: string): Promise<Written>;
  /** An expense and its repayments, or null when it isn't there. */
  expense(id: string): Promise<Found<{ expense: RepaidExpense | null }>>;
  upsertCredit(row: CreditRow): Promise<Written>;
  deleteCredit(id: string): Promise<Written>;
  upsertAllowance(row: AllowanceRow): Promise<Written>;
  deleteAllowance(id: string): Promise<Written>;
  /** Every loan movement's id, kind and amount: what outstanding is worked out from. */
  loanMoves(): Promise<Found<{ rows: { id: string; kind: LoanKind; amount_paise: number }[] }>>;
  upsertLoanMove(row: LoanRow): Promise<Written>;
  deleteLoanMove(id: string): Promise<Written>;
  /** How many buys name the borrowing as what paid for them (Investments). */
  fundedBuys(loanId: string): Promise<Found<{ count: number }>>;
}

type Reply = { data: unknown; error: { message?: string } | null; status: number };

const refusedRead = (reply: Reply): { ok: false; error: string } | null =>
  reply.error ? { ok: false, error: supabaseReason(reply.error, reply.status) } : null;

/** A write that answers no row: it worked unless it failed, named by `id`. */
const done = (reply: Reply, id: string): Written => answer({ ...reply, data: { id } });

/** Writes with `write`, a client holding the secret key; with none, every write says so. */
export function createSupabaseMoneyWrites(write: SupabaseClient | null): MoneyWrites {
  if (!write) return noMoneyWrites();
  return {
    async categories() {
      const reply = await write.from("mn_categories").select("id, name").order("name");
      return refusedRead(reply) ?? { ok: true, rows: (reply.data ?? []) as { id: string; name: string }[] };
    },
    insertCategory: async (name) => answer(await write.from("mn_categories").insert({ name }).select("id").single()),
    renameCategory: async (id, name, at) => first(await write.from("mn_categories").update({ name, updated_at: at }).eq("id", id).select("id")),
    deleteCategory: async (id) => first(await write.from("mn_categories").delete().eq("id", id).select("id")),
    mergeCategories: async (from, into) => done(await write.rpc("mn_merge_categories", { p_from: from, p_into: into }), into),
    insertSpends: async (rows) =>
      done(await write.from("mn_spends").upsert([...rows], { onConflict: "id", ignoreDuplicates: true }), rows[0]?.id ?? ""),
    updateSpend: async ({ id, ...changes }) => first(await write.from("mn_spends").update(changes).eq("id", id).select("id")),
    deleteSpend: async (id) => first(await write.from("mn_spends").delete().eq("id", id).select("id")),
    async expense(id) {
      const [spend, credits] = await Promise.all([
        write.from("mn_spends").select("amount_paise, kind, remarks").eq("id", id).maybeSingle(),
        write.from("mn_credits").select("id, amount_paise").eq("repays_id", id),
      ]);
      const refused = refusedRead(spend) ?? refusedRead(credits);
      if (refused) return refused;
      const row = spend.data as { amount_paise: number; kind: Kind; remarks: string } | null;
      if (!row) return { ok: true, expense: null };
      const repayments = ((credits.data ?? []) as { id: string; amount_paise: number }[]).map((credit) => ({
        id: credit.id,
        amountPaise: credit.amount_paise,
      }));
      return { ok: true, expense: { amountPaise: row.amount_paise, kind: row.kind, remarks: row.remarks, repayments } };
    },
    upsertCredit: async (row) => answer(await write.from("mn_credits").upsert(row, { onConflict: "id" }).select("id").single()),
    deleteCredit: async (id) => first(await write.from("mn_credits").delete().eq("id", id).select("id")),
    upsertAllowance: async (row) => answer(await write.from("mn_allowances").upsert(row, { onConflict: "id" }).select("id").single()),
    deleteAllowance: async (id) => first(await write.from("mn_allowances").delete().eq("id", id).select("id")),
    async loanMoves() {
      const reply = await write.from("mn_family_loan").select("id, kind, amount_paise");
      return refusedRead(reply) ?? { ok: true, rows: (reply.data ?? []) as { id: string; kind: LoanKind; amount_paise: number }[] };
    },
    upsertLoanMove: async (row) => answer(await write.from("mn_family_loan").upsert(row, { onConflict: "id" }).select("id").single()),
    deleteLoanMove: async (id) => first(await write.from("mn_family_loan").delete().eq("id", id).select("id")),
    async fundedBuys(loanId) {
      const reply = await write.from("mn_trades").select("id", { count: "exact", head: true }).eq("loan_id", loanId);
      return refusedRead(reply) ?? { ok: true, count: reply.count ?? 0 };
    },
  };
}

function noMoneyWrites(): MoneyWrites {
  const none = async (): Promise<Written> => ({ ok: false, error: NO_SECRET_KEY, constraint: null });
  const unread = async () => ({ ok: false as const, error: NO_SECRET_KEY });
  return {
    categories: unread,
    insertCategory: none,
    renameCategory: none,
    deleteCategory: none,
    mergeCategories: none,
    insertSpends: none,
    updateSpend: none,
    deleteSpend: none,
    expense: unread,
    upsertCredit: none,
    deleteCredit: none,
    upsertAllowance: none,
    deleteAllowance: none,
    loanMoves: unread,
    upsertLoanMove: none,
    deleteLoanMove: none,
    fundedBuys: unread,
  };
}
