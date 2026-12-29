import { CF_PLATFORM } from "@/lib/codeforces/rows";
import { MAX_REGISTRATIONS_BYTES, saveRegistrations, type Registration } from "@/lib/contests/registrations";
import { readCaptureToken, readSyncEnv } from "@/lib/env";
import { readCapped } from "@/lib/statements/capture";
import { createAdminClient } from "@/lib/supabase/admin";
import { writeFailure } from "@/lib/supabase/reason";

/**
 * Where the userscript posts your registrations, read on Codeforces' contests
 * page. It checks the userscript's bearer token (STATEMENT_CAPTURE_TOKEN), so
 * the proxy lets it through without a session.
 */
export async function POST(request: Request): Promise<Response> {
  const result = await saveRegistrations(
    {
      authorization: request.headers.get("authorization"),
      readBody: () => readCapped(request, MAX_REGISTRATIONS_BYTES),
    },
    { token: readCaptureToken(), save },
  );
  return Response.json(result.body, { status: result.status });
}

/** Writes with the secret key, one update for each answer; rounds the sync hasn't stored are left out. */
async function save(registrations: readonly Registration[]): Promise<{ error: string | null }> {
  try {
    const { supabaseUrl, secretKey } = readSyncEnv();
    const contests = createAdminClient({ supabaseUrl, secretKey }).from("cp_contests");
    for (const registered of [true, false]) {
      const ids = registrations.filter((round) => round.registered === registered).map((round) => round.contestId);
      if (ids.length === 0) continue;
      const reply = await contests.update({ registered }).eq("platform", CF_PLATFORM).in("contest_id", ids);
      const error = writeFailure(reply);
      if (error) return { error };
    }
    return { error: null };
  } catch (error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}
