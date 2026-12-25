import { readLeetCodeEnv } from "@/lib/env";
import { probeHandler } from "@/lib/probe/handler";
import { probeLeetCodeAuth } from "@/lib/probe/leetcode";

/** Owner-only health check: does LeetCode accept the session cookie from this server? */
export const GET = probeHandler("leetcode-auth", () => probeLeetCodeAuth(readLeetCodeEnv()));
