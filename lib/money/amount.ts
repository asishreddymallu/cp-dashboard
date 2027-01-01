/*
 * Rupees as text and paise as integers, with no floating point between
 * them: "12.5" is 1250 paise by reading the digits, and 1250 paise is
 * "₹12.50" by dividing integers.
 */

/** The digits with grouping commas ("1,200", "1,00,000"), up to 2 decimals. */
const AMOUNT = /^(?:\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d{1,2})?$/;
/** More rupee digits than this is past any limit; the answer stays an exact number. */
const MAX_DIGITS = 13;

/**
 * An amount as typed, in paise: "50", "12.5", "₹50", "1,200", "50/-", "rs 50".
 * Null when it isn't one. Zero and huge amounts are numbers: the caller says why they're refused.
 */
export function parsePaise(text: string): number | null {
  const bare = text
    .trim()
    .replace(/^(?:₹|rs\.?|inr)\s*/i, "")
    .replace(/(?:\/-|\s*(?:rs\.?|₹|inr))$/i, "");
  if (!AMOUNT.test(bare)) return null;
  const [whole = "", fraction = ""] = bare.replaceAll(",", "").split(".");
  if (whole.replace(/^0+/, "").length > MAX_DIGITS) return Number.MAX_SAFE_INTEGER;
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

/** "123456789" as "12,34,56,789": Indian grouping (lakh, crore). */
function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;
  const rest = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${rest},${digits.slice(-3)}`;
}

function parts(paise: number): { sign: boolean; whole: number; rest: number } {
  const size = Math.abs(paise);
  return { sign: paise < 0, whole: Math.trunc(size / 100), rest: size % 100 };
}

/** Paise as "₹1,00,000" or "₹12.50": paise show only when there are some. A negative amount leads with "−". */
export function formatRupees(paise: number): string {
  const { sign, whole, rest } = parts(paise);
  const fraction = rest === 0 ? "" : `.${String(rest).padStart(2, "0")}`;
  return `${sign ? "−" : ""}₹${groupIndian(String(whole))}${fraction}`;
}

/** Paise as a plain decimal, "1234.5", exact: what a spreadsheet cell holds. */
export function paiseDecimal(paise: number): string {
  const { sign, whole, rest } = parts(paise);
  const fraction = rest === 0 ? "" : `.${String(rest).padStart(2, "0").replace(/0$/, "")}`;
  return `${sign ? "-" : ""}${whole}${fraction}`;
}

/** Paise as an amount field shows it to edit: "50", "12.50", no ₹ and no commas. */
export function paiseInput(paise: number): string {
  const { whole, rest } = parts(paise);
  return rest === 0 ? String(whole) : `${whole}.${String(rest).padStart(2, "0")}`;
}
