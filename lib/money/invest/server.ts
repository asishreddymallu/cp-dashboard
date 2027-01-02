import "server-only";
import { secretClient } from "@/lib/supabase/secret";
import type { PriceRunDeps } from "./price-run";
import { createSupabasePriceStore } from "./price-store";

/** What a scheduled price run runs on: the secret key's store, the network, and now. */
export function priceRunDeps(): PriceRunDeps {
  return {
    store: createSupabasePriceStore(secretClient("[prices]")),
    fetchFn: fetch,
    now: Date.now(),
    pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  };
}
