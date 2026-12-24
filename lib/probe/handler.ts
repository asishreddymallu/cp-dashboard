import "server-only";
import { NextResponse } from "next/server";
import { getOwnerSession } from "@/lib/auth/session";
import { runProbe, type ProbeOutcome } from "./run";

const NO_STORE = { "cache-control": "no-store" } as const;

/**
 * GET handler for an owner-only health check. Answers 200 when the check
 * passes and 503 when it doesn't, so an uptime monitor can watch it.
 */
export function probeHandler(
  probe: string,
  check: () => Promise<ProbeOutcome>,
): () => Promise<NextResponse> {
  return async function GET() {
    if (!(await getOwnerSession())) {
      return NextResponse.json(
        { error: "Sign in as the owner first." },
        { status: 401, headers: NO_STORE },
      );
    }

    const result = await runProbe(probe, check);
    return NextResponse.json(result, { status: result.ok ? 200 : 503, headers: NO_STORE });
  };
}
