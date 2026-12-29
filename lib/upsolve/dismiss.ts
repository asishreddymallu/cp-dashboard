import { z } from "zod";
import { PROBLEM_ID } from "@/lib/codeforces/problem-id";

const inputSchema = z.object({ problemId: z.string().regex(PROBLEM_ID) });

export type UpsolveChange = { ok: true } | { ok: false; error: string };

export interface DismissDeps {
  isOwner: () => Promise<boolean>;
  /** Records the dismissal with the secret key; resolves to the database's reason when it fails. */
  dismiss: (problemId: string, at: string) => Promise<{ error: string | null }>;
  /** Deletes the dismissal with the secret key; resolves to the database's reason when it fails. */
  restore: (problemId: string) => Promise<{ error: string | null }>;
  now: () => Date;
}

const SIGNED_OUT = "You're signed out. Sign in again to change the upsolve queue.";

/** Takes a problem off the upsolve queue until its next wrong attempt, for the owner only. */
export async function dismissUpsolve(input: unknown, deps: DismissDeps): Promise<UpsolveChange> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That isn't a problem on the queue." };
  const { error } = await deps.dismiss(parsed.data.problemId, deps.now().toISOString());
  if (error) {
    console.error(`[upsolve] dismissing ${parsed.data.problemId} failed:`, error);
    return { ok: false, error: `Couldn't dismiss ${parsed.data.problemId}: ${error}` };
  }
  return { ok: true };
}

/** Undo: puts a dismissed problem back on the queue. */
export async function restoreUpsolve(input: unknown, deps: DismissDeps): Promise<UpsolveChange> {
  if (!(await deps.isOwner())) return { ok: false, error: SIGNED_OUT };
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That isn't a problem on the queue." };
  const { error } = await deps.restore(parsed.data.problemId);
  if (error) {
    console.error(`[upsolve] putting ${parsed.data.problemId} back failed:`, error);
    return { ok: false, error: `Couldn't put ${parsed.data.problemId} back: ${error}` };
  }
  return { ok: true };
}
