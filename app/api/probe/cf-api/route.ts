import { probeCodeforcesApi } from "@/lib/probe/codeforces";
import { probeHandler } from "@/lib/probe/handler";

/** Owner-only health check: does the Codeforces API answer user.status? */
export const GET = probeHandler("cf-api", () => probeCodeforcesApi());
