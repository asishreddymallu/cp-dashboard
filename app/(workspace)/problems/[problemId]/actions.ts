"use server";

import { getOwnerSession } from "@/lib/auth/session";
import { readSyncEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { writeFailure } from "@/lib/supabase/reason";
import {
  saveDraft as saveDraftWith,
  saveTemplate as saveTemplateWith,
  type SaveDeps,
  type SaveResult,
} from "@/lib/workspace/drafts";

const isOwner = async () => (await getOwnerSession()) !== null;

/** Drafts and templates are written with the secret key: the owner only reads them. */
const saveDeps: SaveDeps = {
  isOwner,
  upsert: async (table, row, onConflict) => {
    try {
      const { supabaseUrl, secretKey } = readSyncEnv();
      const reply = await createAdminClient({ supabaseUrl, secretKey }).from(table).upsert(row, { onConflict });
      return { error: writeFailure(reply) };
    } catch (error: unknown) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  },
  now: () => new Date(),
};

/** The editor's autosave: the code for one problem and language. */
export async function saveDraft(input: unknown): Promise<SaveResult> {
  return saveDraftWith(input, saveDeps);
}

/** "Save as my template": the code new drafts in that language start from. */
export async function saveTemplate(input: unknown): Promise<SaveResult> {
  return saveTemplateWith(input, saveDeps);
}

// Runs go through app/api/run/route.ts: as a Server Action, a minute-long run
// would hold up every save, since Next runs a page's actions one at a time.
