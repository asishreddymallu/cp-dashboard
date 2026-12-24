import { readJudge0Env } from "@/lib/env";
import { probeHandler } from "@/lib/probe/handler";
import { runJudge0Probe } from "@/lib/probe/judge0";

// A normal run takes a few seconds (list languages, submit, a few one-second
// polls); 60 s caps the worst case where every request runs to its timeout.
export const maxDuration = 60;

/** Owner-only health check: one C++ compile-and-run on Judge0. Uses one submission of quota. */
export const GET = probeHandler("judge0", () => runJudge0Probe(readJudge0Env()));
