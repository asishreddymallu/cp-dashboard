import "server-only";
import { getOwnerSession } from "@/lib/auth/session";
import { readSyncEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ChangeDeps } from "./change";
import type { ContestChangeDeps } from "./contest-change";
import { createSupabaseContestPlanWrites } from "./contest-store";
import type { GradeChangeDeps } from "./grades-change";
import { createSupabaseGradeWrites } from "./grades-store";
import type { MarkChangeDeps } from "./marks-change";
import { createSupabaseMarkWrites } from "./marks-store";
import { createSupabasePlannerWrites } from "./store";

/**
 * What a Planner change runs on: the owner check, and writes with the secret
 * key when the server has one (without it, every write says so).
 */
export function plannerChangeDeps(): ChangeDeps {
  return {
    isOwner,
    writes: createSupabasePlannerWrites(secretClient()),
    now: () => new Date(),
  };
}

/** What a change to the Planner's contests runs on: the same owner check and secret key. */
export function contestChangeDeps(): ContestChangeDeps {
  return {
    isOwner,
    writes: createSupabaseContestPlanWrites(secretClient()),
    now: () => new Date(),
  };
}

/** What a change to marks, or a course's deletion, runs on. */
export function markChangeDeps(): MarkChangeDeps {
  return {
    isOwner,
    writes: createSupabaseMarkWrites(secretClient()),
    now: () => new Date(),
  };
}

/** What a change to semesters, grades or grade points runs on. */
export function gradeChangeDeps(): GradeChangeDeps {
  return {
    isOwner,
    writes: createSupabaseGradeWrites(secretClient()),
    now: () => new Date(),
  };
}

const isOwner = async () => (await getOwnerSession()) !== null;

/** A client with the secret key, or null (logged) when the server has none. */
function secretClient(): SupabaseClient | null {
  try {
    const { supabaseUrl, secretKey } = readSyncEnv();
    return createAdminClient({ supabaseUrl, secretKey });
  } catch (error: unknown) {
    console.error("[planner]", error instanceof Error ? error.message : String(error));
    return null;
  }
}
