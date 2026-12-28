import { readCaptureToken, readSyncEnv } from "@/lib/env";
import { MAX_CAPTURE_BYTES, captureStatement, readCapped, type StatementRow } from "@/lib/statements/capture";
import { createAdminClient } from "@/lib/supabase/admin";
import { writeFailure } from "@/lib/supabase/reason";

/**
 * Where the statement userscript posts a Codeforces problem page. It checks
 * its own bearer token (STATEMENT_CAPTURE_TOKEN), so the proxy lets it
 * through without a session; the body is read only once the token checks out.
 */
export async function POST(request: Request): Promise<Response> {
  const result = await captureStatement(
    { authorization: request.headers.get("authorization"), readBody: () => readCapped(request, MAX_CAPTURE_BYTES) },
    { token: readCaptureToken(), save: saveStatement, now: () => new Date() },
  );
  return Response.json(result.body, { status: result.status });
}

/** Writes with the secret key: the owner only reads cp_statements. */
async function saveStatement(row: StatementRow): Promise<{ error: string | null }> {
  try {
    const { supabaseUrl, secretKey } = readSyncEnv();
    const reply = await createAdminClient({ supabaseUrl, secretKey })
      .from("cp_statements")
      .upsert(row, { onConflict: "platform,problem_id" });
    return { error: writeFailure(reply) };
  } catch (error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}
