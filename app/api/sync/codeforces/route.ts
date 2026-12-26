import { syncRouteHandler } from "@/lib/codeforces/handler";
import { syncCodeforces } from "@/lib/codeforces/run";
import { readCronSecret } from "@/lib/env";

// The sync stops calling Codeforces after 45 s (RUN_BUDGET_MS), leaving 15 s
// for the last writes; its lease (90 s) outlives this limit.
export const maxDuration = 60;

/** The scheduled sync: pg_cron posts here every 10 minutes with Authorization: Bearer <CRON_SECRET>. */
export const POST = syncRouteHandler({ readSecret: () => readCronSecret(), sync: syncCodeforces });
