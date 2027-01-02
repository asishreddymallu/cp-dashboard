import { getOwnerSession } from "@/lib/auth/session";
import { exportMoney } from "@/lib/money/export";
import { loadPortfolio } from "@/lib/money/invest/load";
import { loadLedger } from "@/lib/money/load";
import { createClient } from "@/lib/supabase/server";

/**
 * Money's Excel download (docs/MONEY.md): ?month=2027-01, ?year=2027 or
 * ?all=1. The proxy needs a session here; exportMoney checks it's the
 * owner's, and the ledger is read with that session (RLS).
 */
export async function GET(request: Request): Promise<Response> {
  return exportMoney(new URL(request.url).searchParams, {
    isOwner: async () => (await getOwnerSession()) !== null,
    readLedger: async () => loadLedger(await createClient()),
    readPortfolio: async () => loadPortfolio(await createClient()),
    now: () => Date.now(),
  });
}
