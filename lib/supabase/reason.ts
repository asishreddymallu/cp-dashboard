/** The longest reason kept from a Supabase error: it is stored in cp_sync_state and shown on Today. */
export const MAX_REASON_LENGTH = 200;

/**
 * Supabase's reason for a failed request, short and on one line. PostgREST's
 * JSON errors carry a message, but supabase-js passes any other body through
 * as the message too: a gateway's HTML error page, or nothing at all, and a
 * JSON body without one gives no message. Those become the HTTP status.
 */
export function supabaseReason(error: { message?: string }, status: number): string {
  const message = (error.message ?? "").replace(/\s+/g, " ").trim();
  if (message === "") return `HTTP ${status} with no reason given`;
  if (message.startsWith("<")) return `HTTP ${status}, not a Supabase reply`;
  if (message.length <= MAX_REASON_LENGTH) return message;
  return `${message.slice(0, MAX_REASON_LENGTH - 1)}…`;
}

/**
 * Why a write failed, or null when it didn't. The error object itself is the
 * failure: its message can be empty (see above), and an empty message must
 * not read as success.
 */
export function writeFailure(reply: { error: { message?: string } | null; status: number }): string | null {
  return reply.error === null ? null : supabaseReason(reply.error, reply.status);
}
