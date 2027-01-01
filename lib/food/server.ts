import "server-only";
import { getOwnerSession } from "@/lib/auth/session";
import { secretClient } from "@/lib/supabase/secret";
import type { FoodChangeDeps } from "./change";
import { createSupabaseFoodWrites } from "./store";

/** What a food change runs on: the owner check, and writes with the secret key when the server has one. */
export function foodChangeDeps(): FoodChangeDeps {
  return {
    isOwner: async () => (await getOwnerSession()) !== null,
    writes: createSupabaseFoodWrites(secretClient("[food]")),
    now: () => new Date(),
  };
}
