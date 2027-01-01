import "server-only";
import { getOwnerSession } from "@/lib/auth/session";
import { secretClient } from "@/lib/supabase/secret";
import type { MoneyChangeDeps } from "./change";
import { createSupabaseMoneyWrites } from "./store";

/** What a money change runs on: the owner check, and writes with the secret key when the server has one. */
export function moneyChangeDeps(): MoneyChangeDeps {
  return {
    isOwner: async () => (await getOwnerSession()) !== null,
    writes: createSupabaseMoneyWrites(secretClient("[money]")),
    now: () => new Date(),
  };
}
