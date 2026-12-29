import { z } from "zod";
import { tokenMatches } from "@/lib/statements/capture";

/** A contests page names a few dozen rounds at most; more is not the userscript. */
const MAX_ROUNDS = 50;
/** The registrations route reads this much of a body at most. */
export const MAX_REGISTRATIONS_BYTES = 8_192;

const registrationsSchema = z.object({
  contests: z
    .array(z.object({ contestId: z.string().regex(/^\d{1,6}$/), registered: z.boolean() }))
    .min(1)
    .max(MAX_ROUNDS),
});

export interface Registration {
  contestId: string;
  registered: boolean;
}

export interface RegistrationsRequest {
  authorization: string | null;
  /** Reads the body, or gives null once it passes MAX_REGISTRATIONS_BYTES; called only after the token checks out. */
  readBody: () => Promise<string | null>;
}

export interface RegistrationsResponse {
  status: 200 | 400 | 401 | 413 | 500 | 503;
  body: { ok: true; saved: number } | { ok: false; error: string };
}

export interface RegistrationsDeps {
  /** STATEMENT_CAPTURE_TOKEN, the userscript's one token; null when it isn't set. */
  token: string | null;
  /** Records each round's registration in cp_contests, for rounds the sync has stored. */
  save: (registrations: readonly Registration[]) => Promise<{ error: string | null }>;
}

const fail = (status: RegistrationsResponse["status"], error: string): RegistrationsResponse => ({
  status,
  body: { ok: false, error },
});

/**
 * Where the userscript posts what Codeforces' contests page showed you signed
 * in: registered or not, round by round. The token comes first, so nothing is
 * read without it.
 */
export async function saveRegistrations(
  request: RegistrationsRequest,
  deps: RegistrationsDeps,
): Promise<RegistrationsResponse> {
  if (!deps.token) return fail(503, "The userscript isn't set up: STATEMENT_CAPTURE_TOKEN is missing.");
  if (!tokenMatches(request.authorization, deps.token)) return fail(401, "Wrong or missing capture token.");
  const body = await request.readBody();
  if (body === null) return fail(413, "That's too much to be a contests page's registrations.");

  const parsed = registrationsSchema.safeParse(parseJson(body));
  if (!parsed.success) return fail(400, "That isn't a list of registrations the dashboard can read.");
  // The last word on a round wins, should one be named twice.
  const latest = [...new Map(parsed.data.contests.map((round) => [round.contestId, round] as const)).values()];

  const { error } = await deps.save(latest);
  if (error) {
    console.error("[contests] saving registrations failed:", error);
    return fail(500, "Couldn't save the registrations.");
  }
  return { status: 200, body: { ok: true, saved: latest.length } };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
