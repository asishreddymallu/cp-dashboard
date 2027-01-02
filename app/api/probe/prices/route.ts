import { probeHandler } from "@/lib/probe/handler";
import { probePriceSources } from "@/lib/probe/prices";

/** Owner-only health check: do NSE's archives and Yahoo's chart answer from here? */
export const GET = probeHandler("prices", () => probePriceSources());
