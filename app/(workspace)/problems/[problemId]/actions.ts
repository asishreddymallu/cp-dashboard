"use server";

import { after } from "next/server";
import { getOwnerSession } from "@/lib/auth/session";
import { readRunnerEnv, readSyncEnv } from "@/lib/env";
import { runCode as runCodeWith, type RunCodeResult } from "@/lib/run/run-code";
import { runInSandbox } from "@/lib/run/sandbox-runner";
import { snapshotSandbox } from "@/lib/run/vercel-sandbox";
import { createAdminClient } from "@/lib/supabase/admin";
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
      const { error } = await createAdminClient({ supabaseUrl, secretKey }).from(table).upsert(row, { onConflict });
      return { error: error?.message ?? null };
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

/**
 * The workspace's Run: the owner's code against the given inputs, in a fresh
 * sandbox. The sandbox stops after the reply has gone (after()), so the
 * click only waits for the results.
 */
export async function runCode(input: unknown): Promise<RunCodeResult> {
  const runner = readRunnerEnv();
  return runCodeWith(input, {
    isOwner,
    run: runner
      ? (request) => runInSandbox(request, { createSandbox: snapshotSandbox(runner.snapshotId), defer: after })
      : null,
  });
}
