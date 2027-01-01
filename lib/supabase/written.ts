import { writeFailure } from "./reason";

/** The row's id, or why the write failed and the constraint it broke, if it named one. */
export type Written = { ok: true; id: string } | { ok: false; error: string; constraint: string | null };

/** An update that matched no row: deleted, or never there. */
export const NOT_THERE = "It isn't there any more: reload the page.";

/** Every write says so when the server has no secret key. */
export const NO_SECRET_KEY = "The server has no SUPABASE_SECRET_KEY, so nothing can be saved.";

const CONSTRAINT = /constraint "([^"]+)"/;

interface Reply {
  data: unknown;
  error: { message?: string } | null;
  status: number;
}

/** A write's reply as Written: the row's id, or why it failed and the constraint it broke. */
export function answer(reply: Reply): Written {
  const failure = writeFailure(reply);
  if (failure !== null) return { ok: false, error: failure, constraint: CONSTRAINT.exec(failure)?.[1] ?? null };
  const id: unknown = (reply.data as { id?: unknown } | null | undefined)?.id;
  return typeof id === "string" ? { ok: true, id } : { ok: false, error: NOT_THERE, constraint: null };
}

/** What a change read before writing, or why it couldn't look. */
export type Found<T> = ({ ok: true } & T) | { ok: false; error: string };

/** An update's or delete's reply (a list of rows) as Written: its first row's id. */
export function first(reply: Reply): Written {
  return answer({ ...reply, data: Array.isArray(reply.data) ? reply.data[0] : reply.data });
}
