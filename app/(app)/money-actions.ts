"use server";

import type { Change } from "@/lib/change-result";
import { getOwnerSession } from "@/lib/auth/session";
import { istDay } from "@/lib/date";
import * as money from "@/lib/money/change";
import { entryData, type EntryData } from "@/lib/money/entry";
import { loadLedger } from "@/lib/money/load";
import { moneyChangeDeps } from "@/lib/money/server";
import { createClient } from "@/lib/supabase/server";

/*
 * Money's changes, for quick entry (m), the Spending and Family loan pages
 * and Today's Spending card. Each checks the owner and validates its input
 * (lib/money/change.ts); the page refreshes itself after a change.
 */

/** What quick entry needs when it opens: your categories, the tagger's history, and expenses a repayment can name. */
export async function moneyEntryData(): Promise<{ ok: true; data: EntryData } | { ok: false; error: string }> {
  if ((await getOwnerSession()) === null) return { ok: false, error: "You're signed out. Sign in again to log money." };
  const load = await loadLedger(await createClient());
  if (!load.ok) return { ok: false, error: `Couldn't read your money: ${load.error}` };
  return { ok: true, data: entryData(load.data, istDay(Date.now())) };
}

export async function logSpends(input: unknown): Promise<Change> {
  return money.logSpends(input, moneyChangeDeps());
}

export async function saveSpend(input: unknown): Promise<Change> {
  return money.saveSpend(input, moneyChangeDeps());
}

export async function deleteSpend(input: unknown): Promise<Change> {
  return money.deleteSpend(input, moneyChangeDeps());
}

export async function saveCredit(input: unknown): Promise<Change> {
  return money.saveCredit(input, moneyChangeDeps());
}

export async function deleteCredit(input: unknown): Promise<Change> {
  return money.deleteCredit(input, moneyChangeDeps());
}

export async function saveAllowance(input: unknown): Promise<Change> {
  return money.saveAllowance(input, moneyChangeDeps());
}

export async function deleteAllowance(input: unknown): Promise<Change> {
  return money.deleteAllowance(input, moneyChangeDeps());
}

export async function saveLoanMove(input: unknown): Promise<Change> {
  return money.saveLoanMove(input, moneyChangeDeps());
}

export async function deleteLoanMove(input: unknown): Promise<Change> {
  return money.deleteLoanMove(input, moneyChangeDeps());
}

export async function renameCategory(input: unknown): Promise<Change> {
  return money.renameCategory(input, moneyChangeDeps());
}

export async function deleteCategory(input: unknown): Promise<Change> {
  return money.deleteCategory(input, moneyChangeDeps());
}

export async function mergeCategories(input: unknown): Promise<Change> {
  return money.mergeCategories(input, moneyChangeDeps());
}
