import { z } from "zod";
import { PROBLEM_ID } from "@/lib/codeforces/problem-id";
import { CF_PLATFORM } from "@/lib/codeforces/rows";
import { LANGUAGE_IDS } from "@/lib/run/languages";
import { MAX_CODE_BYTES } from "@/lib/run/limits";

/** How far the browser's clock may be from the server's before its stamp is ignored. */
const CLOCK_TRUST_MS = 24 * 60 * 60 * 1000;

const code = z.string().refine((text) => new TextEncoder().encode(text).length <= MAX_CODE_BYTES);
const draftSchema = z.object({
  problemId: z.string().regex(PROBLEM_ID),
  language: z.enum(LANGUAGE_IDS),
  code,
  /** When the browser took this code, by its own clock (epoch ms). */
  editedAt: z.number().int().positive().optional(),
});
const templateSchema = z.object({ language: z.enum(LANGUAGE_IDS), code });

export type SaveResult = { ok: true; savedAt: string } | { ok: false; error: string };

type Table = "cp_drafts" | "cp_templates";

export interface SaveDeps {
  isOwner: () => Promise<boolean>;
  /** An upsert with the secret key; resolves to the database's error message, if any. */
  upsert: (table: Table, row: Record<string, string>, onConflict: string) => Promise<{ error: string | null }>;
  now: () => Date;
}

const SIGNED_OUT = "You're signed out. Sign in again to save.";

/**
 * The editor's code for a problem and language, saved as the owner types.
 * It's stamped with the browser's own time for that code, so the browser can
 * tell its unsaved copy from this draft on one clock (see pickDraft); the
 * server's time stands in when the browser's clock is far off.
 */
export async function saveDraft(input: unknown, deps: SaveDeps): Promise<SaveResult> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const draft = draftSchema.safeParse(input);
  if (!draft.success) return { ok: false, error: "That draft can't be saved." };

  const now = deps.now();
  const { problemId, language, code: text, editedAt } = draft.data;
  const trusted = editedAt !== undefined && Math.abs(editedAt - now.getTime()) <= CLOCK_TRUST_MS;
  const savedAt = (trusted ? new Date(editedAt) : now).toISOString();
  const row = { platform: CF_PLATFORM, problem_id: problemId, language, code: text, updated_at: savedAt };
  return write(deps, "cp_drafts", row, "platform,problem_id,language", savedAt, "Couldn't save the draft.");
}

/** The code new drafts in a language start from. */
export async function saveTemplate(input: unknown, deps: SaveDeps): Promise<SaveResult> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const template = templateSchema.safeParse(input);
  if (!template.success) return { ok: false, error: "That template can't be saved." };

  const savedAt = deps.now().toISOString();
  const row = { language: template.data.language, code: template.data.code, updated_at: savedAt };
  return write(deps, "cp_templates", row, "language", savedAt, "Couldn't save the template.");
}

async function write(
  deps: SaveDeps,
  table: Table,
  row: Record<string, string>,
  onConflict: string,
  savedAt: string,
  failure: string,
): Promise<SaveResult> {
  const { error } = await deps.upsert(table, row, onConflict);
  if (error) {
    console.error(`[drafts] saving ${table} failed:`, error);
    return { ok: false, error: failure };
  }
  return { ok: true, savedAt };
}
