import "server-only";
import { getOwnerSession } from "@/lib/auth/session";
import { secretClient } from "@/lib/supabase/secret";
import type { LogChangeDeps } from "./log-change";
import { createSupabaseLogWrites } from "./log-store";
import type { SplitChangeDeps } from "./split-change";
import { createSupabaseSplitWrites } from "./split-store";

/*
 * What a fitness change runs on: the owner check, and writes with the
 * secret key when the server has one (without it, every write says so).
 */

const TAG = "[fitness]";
const isOwner = async () => (await getOwnerSession()) !== null;

export function splitChangeDeps(): SplitChangeDeps {
  return { isOwner, writes: createSupabaseSplitWrites(secretClient(TAG)), now: () => new Date() };
}

export function logChangeDeps(): LogChangeDeps {
  return { isOwner, writes: createSupabaseLogWrites(secretClient(TAG)), now: () => new Date() };
}
