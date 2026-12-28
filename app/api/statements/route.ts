import { readCaptureToken, readSyncEnv } from "@/lib/env";
import { MAX_CAPTURE_BYTES, captureStatement, type StatementRow } from "@/lib/statements/capture";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Where the statement userscript posts a Codeforces problem page. It checks
 * its own bearer token (STATEMENT_CAPTURE_TOKEN), so the proxy lets it
 * through without a session.
 */
export async function POST(request: Request): Promise<Response> {
  if (Number(request.headers.get("content-length") ?? "0") > MAX_CAPTURE_BYTES) {
    return Response.json({ ok: false, error: "That page is too big to be a statement." }, { status: 413 });
  }
  const result = await captureStatement(
    { authorization: request.headers.get("authorization"), body: await request.text() },
    { token: readCaptureToken(), save: saveStatement, now: () => new Date() },
  );
  return Response.json(result.body, { status: result.status });
}

/** Writes with the secret key: the owner only reads cp_statements. */
async function saveStatement(row: StatementRow): Promise<{ error: string | null }> {
  try {
    const { supabaseUrl, secretKey } = readSyncEnv();
    const { error } = await createAdminClient({ supabaseUrl, secretKey })
      .from("cp_statements")
      .upsert(row, { onConflict: "platform,problem_id" });
    return { error: error?.message ?? null };
  } catch (error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}
