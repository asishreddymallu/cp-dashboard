import { syncRouteHandler } from "@/lib/codeforces/handler";
import { readCronSecret } from "@/lib/env";
import { googleRunDeps } from "@/lib/google/server";
import { runGoogleSync } from "@/lib/google/sync-run";

export const maxDuration = 60;

/**
 * The scheduled Google sync (Planner part 3, round 1): pg_cron posts here
 * every 10 minutes with Authorization: Bearer <CRON_SECRET>. It syncs the
 * Kernel calendar each run and imports Classroom every 2 hours; off on
 * previews, where Google isn't set up.
 */
export const POST = syncRouteHandler({
  readSecret: () => readCronSecret(),
  sync: () => runGoogleSync(googleRunDeps(), { classroom: "due", calendar: true }),
  label: "Google",
});
