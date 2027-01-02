import { syncRouteHandler } from "@/lib/codeforces/handler";
import { readCronSecret } from "@/lib/env";
import { runPrices } from "@/lib/money/invest/price-run";
import { priceRunDeps } from "@/lib/money/invest/server";

// A run asks Yahoo at most 50 times and NSE for at most 9 files, a second
// apart: well inside this. Its lease (90 s) outlives the limit.
export const maxDuration = 60;

/**
 * The scheduled price run (Money, round 2): pg_cron posts here every 15
 * minutes with Authorization: Bearer <CRON_SECRET>. It reads NSE's symbol
 * lists when they're due (the first run after a deploy included), prices
 * during market hours, the day's close after it, and earlier days' closes.
 */
export const POST = syncRouteHandler({
  readSecret: () => readCronSecret(),
  sync: () => runPrices(priceRunDeps()),
  label: "price",
});
