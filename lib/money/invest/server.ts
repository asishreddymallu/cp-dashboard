import "server-only";
import { getOwnerSession } from "@/lib/auth/session";
import { secretClient } from "@/lib/supabase/secret";
import type { InvestChangeDeps } from "./change";
import type { PriceRunDeps } from "./price-run";
import { createSupabasePriceStore } from "./price-store";
import { createSupabaseInvestWrites } from "./store";

/** What a scheduled price run runs on: the secret key's store, the network, and now. */
export function priceRunDeps(): PriceRunDeps {
  return {
    store: createSupabasePriceStore(secretClient("[prices]")),
    fetchFn: fetch,
    now: Date.now(),
    pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  };
}

/** What an investment change runs on: the owner check, and writes with the secret key when the server has one. */
export function investChangeDeps(): InvestChangeDeps {
  return {
    isOwner: async () => (await getOwnerSession()) !== null,
    writes: createSupabaseInvestWrites(secretClient("[investments]")),
    now: () => new Date(),
  };
}
