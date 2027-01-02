import { formatShortDay, IST_OFFSET_MS } from "@/lib/date";
import { formatRupees } from "../amount";
import type { CurrentPrice } from "./prices";

/*
 * How Investments writes its numbers (docs/MONEY.md, round 2): a gain or a
 * loss always carries its sign, so colour is never all there is to it.
 */

/** "+₹1,200", "−₹300.50", "₹0". */
export function formatSigned(paise: number): string {
  if (paise === 0) return formatRupees(0);
  return paise > 0 ? `+${formatRupees(paise)}` : formatRupees(paise);
}

/** A rate as a signed percent to 2 places: "+12.34%", "−3.10%", "0.00%". */
export function formatRate(rate: number): string {
  const percent = (rate * 100).toFixed(2);
  if (Number(percent) === 0) return "0.00%";
  return rate > 0 ? `+${percent}%` : `−${percent.replace("-", "")}%`;
}

/** Up, down or flat, for the ▲ and ▼ beside a figure. */
export function direction(value: number): "up" | "down" | "flat" {
  return value > 0 ? "up" : value < 0 ? "down" : "flat";
}

/** "15:29" in India. */
function istTime(at: number): string {
  const ist = new Date(at + IST_OFFSET_MS);
  return `${String(ist.getUTCHours()).padStart(2, "0")}:${String(ist.getUTCMinutes()).padStart(2, "0")}`;
}

/** When a price is from: "15:29 today", "15:29, Fri 1 Jan", or "Close, Fri 1 Jan". */
export function priceAsOf(price: Pick<CurrentPrice, "day" | "at">, today: string): string {
  if (price.at === null) return `Close, ${formatShortDay(price.day)}`;
  return price.day === today ? `${istTime(price.at)} today` : `${istTime(price.at)}, ${formatShortDay(price.day)}`;
}

/** The last time a price run went through, in words: "at 15:22 today", "on Fri 1 Jan, 23:07". */
export function ranAt(at: number, today: string, day: string): string {
  return day === today ? `at ${istTime(at)} today` : `on ${formatShortDay(day)}, ${istTime(at)}`;
}
