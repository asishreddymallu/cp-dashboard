import { probeCodeforcesProblem } from "@/lib/probe/codeforces";
import { probeHandler } from "@/lib/probe/handler";

/** Owner-only health check: can this server read a Codeforces problem page? */
export const GET = probeHandler("cf-problem", () => probeCodeforcesProblem());
