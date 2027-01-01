import { z } from "zod";
import { NOT_THERE, type Written } from "@/lib/supabase/written";

/**
 * What a module's change answers (Fitness and Food; the Planner has its own
 * copy, PlannerChange): the row's id, or a reason fit to show beside the button.
 */
export type Change = { ok: true; id: string } | { ok: false; error: string };

/** The zod error's first message, or `fallback`. */
export function invalid(error: z.ZodError, fallback: string): Change {
  return { ok: false, error: error.issues[0]?.message ?? fallback };
}

/**
 * The write's answer, with a clash the database caught put in words when
 * `explain` knows its constraint. A failure is logged under `tag` ("[fitness]").
 */
export function settle(
  written: Written,
  tag: string,
  explain: (constraint: string) => string | null = () => null,
): Change {
  if (written.ok) return written;
  console.error(`${tag} write failed:`, written.error);
  if (written.error === NOT_THERE) return { ok: false, error: NOT_THERE };
  const known = written.constraint === null ? null : explain(written.constraint);
  return { ok: false, error: known ?? `Couldn't save it: ${written.error}` };
}

/** Text from a form: trimmed, at most `max` characters, and empty as none. */
export const optionalText = (max: number, error: string) =>
  z
    .string()
    .trim()
    .max(max, { error })
    .nullable()
    .transform((value) => (value === null || value === "" ? null : value));

/** A real calendar day, "YYYY-MM-DD". */
export const dayText = (error: string) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, { error })
    .refine((day) => {
      const at = Date.parse(`${day}T00:00:00Z`);
      return Number.isFinite(at) && new Date(at).toISOString().startsWith(day);
    }, { error });

/** A time of day, "HH:MM", 00:00 to 23:59. */
export const timeText = (error: string) => z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, { error });
