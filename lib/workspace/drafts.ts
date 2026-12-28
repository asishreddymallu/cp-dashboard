import { z } from "zod";
import { CF_PLATFORM } from "@/lib/codeforces/rows";
import { LANGUAGE_IDS } from "@/lib/run/languages";

/** Codeforces' own limit on a submission's source, and the tables'. */
const MAX_CODE_BYTES = 65_536;
/** A Codeforces problem id: the contest, then the index, such as 1985F, 4A1 or 102035A. */
export const PROBLEM_ID = /^[0-9]{1,6}[A-Z][A-Z0-9]{0,3}$/;

const code = z.string().refine((text) => new TextEncoder().encode(text).length <= MAX_CODE_BYTES);
const draftSchema = z.object({ problemId: z.string().regex(PROBLEM_ID), language: z.enum(LANGUAGE_IDS), code });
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

/** The editor's code for a problem and language, saved as the owner types. */
export async function saveDraft(input: unknown, deps: SaveDeps): Promise<SaveResult> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const draft = draftSchema.safeParse(input);
  if (!draft.success) return { ok: false, error: "That draft can't be saved." };

  const savedAt = deps.now().toISOString();
  const { problemId, language, code: text } = draft.data;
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
