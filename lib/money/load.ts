import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseReason } from "@/lib/supabase/reason";
import { readAll, type PagedReply } from "@/lib/supabase/read-all";
import { CATEGORY_BY, KINDS, LOAN_KINDS, PURPOSES, type Ledger } from "./model";

/*
 * Money's reads, with the signed-in session (RLS: the owner's only). The
 * ledger is small (a few thousand rows a year), so pages read it whole, a
 * thousand rows at a time, and work out what they show from it. Rows are
 * checked before they're used; anything unexpected is an error.
 */

export type MoneyLoad<T> = { ok: true; data: T } | { ok: false; error: string };

const amount = z.number().int().positive();
const dayColumn = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const categoryRow = z.object({ id: z.string(), name: z.string() });
const spendRow = z.object({
  id: z.string(),
  day: dayColumn,
  amount_paise: amount,
  remarks: z.string(),
  kind: z.enum(KINDS),
  category_id: z.string().nullable(),
  category_by: z.enum(CATEGORY_BY).nullable(),
});
const creditRow = z.object({ id: z.string(), day: dayColumn, amount_paise: amount, reason: z.string(), repays_id: z.string().nullable() });
const allowanceRow = z.object({ id: z.string(), day: dayColumn, amount_paise: amount, note: z.string().nullable() });
const loanRow = z.object({
  id: z.string(),
  day: dayColumn,
  kind: z.enum(LOAN_KINDS),
  amount_paise: amount,
  purpose: z.enum(PURPOSES).nullable(),
  note: z.string().nullable(),
});

function checked<T>(what: string, schema: z.ZodType<T>, reply: PagedReply): MoneyLoad<T> {
  if (reply.error) return { ok: false, error: supabaseReason(reply.error, reply.status) };
  const rows = schema.safeParse(reply.data);
  return rows.success ? { ok: true, data: rows.data } : { ok: false, error: `Supabase returned ${what} in an unexpected shape.` };
}

/** Every row of `table`, oldest day first, then by when it was written. */
function every(supabase: SupabaseClient, table: string, columns: string) {
  return readAll((from, to) => supabase.from(table).select(columns).order("day").order("created_at").order("id").range(from, to));
}

/** Everything Money holds. */
export async function loadLedger(supabase: SupabaseClient): Promise<MoneyLoad<Ledger>> {
  const [categories, spends, credits, allowances, loan] = await Promise.all([
    readAll((from, to) => supabase.from("mn_categories").select("id, name").order("name").order("id").range(from, to)),
    every(supabase, "mn_spends", "id, day, amount_paise, remarks, kind, category_id, category_by"),
    every(supabase, "mn_credits", "id, day, amount_paise, reason, repays_id"),
    every(supabase, "mn_allowances", "id, day, amount_paise, note"),
    every(supabase, "mn_family_loan", "id, day, kind, amount_paise, purpose, note"),
  ]);
  const categoryRows = checked("categories", z.array(categoryRow), categories);
  if (!categoryRows.ok) return categoryRows;
  const spendRows = checked("expenses", z.array(spendRow), spends);
  if (!spendRows.ok) return spendRows;
  const creditRows = checked("credits", z.array(creditRow), credits);
  if (!creditRows.ok) return creditRows;
  const allowanceRows = checked("the allowance", z.array(allowanceRow), allowances);
  if (!allowanceRows.ok) return allowanceRows;
  const loanRows = checked("the family loan", z.array(loanRow), loan);
  if (!loanRows.ok) return loanRows;
  return {
    ok: true,
    data: {
      categories: categoryRows.data,
      spends: spendRows.data.map((row) => ({
        id: row.id,
        day: row.day,
        amountPaise: row.amount_paise,
        remarks: row.remarks,
        kind: row.kind,
        categoryId: row.category_id,
        categoryBy: row.category_by,
      })),
      credits: creditRows.data.map((row) => ({ id: row.id, day: row.day, amountPaise: row.amount_paise, reason: row.reason, repaysId: row.repays_id })),
      allowances: allowanceRows.data.map((row) => ({ id: row.id, day: row.day, amountPaise: row.amount_paise, note: row.note })),
      loan: loanRows.data.map((row) => ({
        id: row.id,
        day: row.day,
        kind: row.kind,
        amountPaise: row.amount_paise,
        purpose: row.purpose,
        note: row.note,
      })),
    },
  };
}
