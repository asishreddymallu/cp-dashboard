import type { SymbolInfo } from "./model";

/*
 * NSE's public files (docs/MONEY.md, round 2), read from nsearchives, which
 * answers from Vercel's Mumbai region (tested 2 Jan 2027; NSE's website and
 * its live API refuse cloud servers):
 *   - the stock list (EQUITY_L.csv) and the ETF list (eq_etfseclist.csv);
 *   - each trading day's price file, the bhavcopy: since 8 July 2024 the
 *     "UDiFF" zip (BhavCopy_NSE_CM_0_0_0_YYYYMMDD_F_0000.csv.zip), before it
 *     the older cmDDMONYYYYbhav.csv.zip. A day with no file had no trading.
 * Reading only: NSE's terms allow personal use, and Kernel shares nothing.
 */

const ARCHIVES = "https://nsearchives.nseindia.com";
export const EQUITY_LIST_URL = `${ARCHIVES}/content/equities/EQUITY_L.csv`;
export const ETF_LIST_URL = `${ARCHIVES}/content/equities/eq_etfseclist.csv`;
/** The first day NSE published the UDiFF file; before it, the older format. */
export const UDIFF_FROM = "2024-07-08";
const MONTH_CODES = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"] as const;
/** The series a symbol's close is read from when it trades in several: normal shares first. */
const SERIES_ORDER = ["EQ", "BE", "BZ"];

/** The day's price file, in the format NSE used that day. */
export function bhavcopyUrl(day: string): { url: string; format: "udiff" | "legacy" } {
  const [year = "", month = "", date = ""] = day.split("-");
  if (day >= UDIFF_FROM) {
    return { url: `${ARCHIVES}/content/cm/BhavCopy_NSE_CM_0_0_0_${year}${month}${date}_F_0000.csv.zip`, format: "udiff" };
  }
  const code = MONTH_CODES[Number(month) - 1] ?? "";
  return { url: `${ARCHIVES}/content/historical/EQUITIES/${year}/${code}/cm${date}${code}${year}bhav.csv.zip`, format: "legacy" };
}

/** A CSV's rows as trimmed cells: NSE's files quote nothing, but a quoted cell is read whole. */
export function csvRows(text: string): string[][] {
  return text
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "")
    .map((line) => {
      const cells: string[] = [];
      let cell = "";
      let quoted = false;
      for (let index = 0; index < line.length; index += 1) {
        const char = line[index];
        if (char === '"') {
          if (quoted && line[index + 1] === '"') {
            cell += '"';
            index += 1;
          } else quoted = !quoted;
        } else if (char === "," && !quoted) {
          cells.push(cell.trim());
          cell = "";
        } else cell += char;
      }
      cells.push(cell.trim());
      return cells;
    });
}

/** The rows as objects by their header's names (trimmed, as NSE pads some: " SERIES"). */
function records(text: string): Record<string, string>[] {
  const [header, ...rows] = csvRows(text);
  if (!header) return [];
  return rows.map((row) => Object.fromEntries(header.map((name, index) => [name, row[index] ?? ""])));
}

/**
 * A price as NSE or Yahoo writes it ("1230.70", "1230.7", "12.345") in whole
 * paise, rounded half up from its digits, never through a float. Null when
 * it isn't a positive price.
 */
export function pricePaise(text: string): number | null {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text.trim());
  if (!match) return null;
  const [, whole = "", fraction = ""] = match;
  const paise = Number(whole) * 100 + Number(fraction.slice(0, 2).padEnd(2, "0")) + (Number(fraction[2] ?? "0") >= 5 ? 1 : 0);
  return Number.isSafeInteger(paise) && paise > 0 ? paise : null;
}

const ISIN = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;
const SYMBOL = /^[A-Z0-9][A-Z0-9&_.-]{0,19}$/;
const clip = (text: string, max: number) => (text.length > max ? text.slice(0, max) : text);

/** NSE's stock list: symbol, name, series and ISIN. Rows it can't use are left out. */
export function parseEquityList(text: string): SymbolInfo[] {
  return records(text).flatMap((row): SymbolInfo[] => {
    const symbol = row.SYMBOL ?? "";
    const name = row["NAME OF COMPANY"] ?? "";
    if (!SYMBOL.test(symbol) || name === "") return [];
    const isin = row["ISIN NUMBER"] ?? "";
    const series = row.SERIES ?? "";
    return [{ symbol, name: clip(name, 200), kind: "equity", series: series.length >= 1 && series.length <= 4 ? series : null, isin: ISIN.test(isin) ? isin : null, listed: true }];
  });
}

/** NSE's ETF list, named by what each tracks: "Nifty 50 ETF", "Gold ETF". */
export function parseEtfList(text: string): SymbolInfo[] {
  return records(text).flatMap((row): SymbolInfo[] => {
    const symbol = row.Symbol ?? "";
    const tracks = row["Underlying Asset"] || row.SecurityName || "";
    if (!SYMBOL.test(symbol) || tracks === "") return [];
    const isin = row.ISINNumber ?? "";
    const name = /\betf\b/i.test(tracks) ? tracks : `${tracks} ETF`;
    return [{ symbol, name: clip(name, 200), kind: "etf", series: null, isin: ISIN.test(isin) ? isin : null, listed: true }];
  });
}

/** Both lists as one, by symbol; a symbol on both is taken as the ETF. */
export function mergeSymbolLists(equities: readonly SymbolInfo[], etfs: readonly SymbolInfo[]): SymbolInfo[] {
  const bySymbol = new Map<string, SymbolInfo>();
  for (const each of [...equities, ...etfs]) bySymbol.set(each.symbol, each);
  return [...bySymbol.values()].toSorted((a, b) => a.symbol.localeCompare(b.symbol));
}

const seriesRank = (series: string) => {
  const index = SERIES_ORDER.indexOf(series);
  return index === -1 ? SERIES_ORDER.length : index;
};

/** Each symbol's close, in paise, from the day's price file (either format); only `wanted` when given. */
export function parseBhavcopy(text: string, format: "udiff" | "legacy", wanted?: ReadonlySet<string>): Map<string, number> {
  const columns = format === "udiff"
    ? { symbol: "TckrSymb", series: "SctySrs", close: "ClsPric" }
    : { symbol: "SYMBOL", series: "SERIES", close: "CLOSE" };
  const best = new Map<string, { rank: number; paise: number }>();
  for (const row of records(text)) {
    if (format === "udiff" && row.FinInstrmTp !== "STK") continue;
    const symbol = row[columns.symbol] ?? "";
    if (wanted && !wanted.has(symbol)) continue;
    const paise = pricePaise(row[columns.close] ?? "");
    if (paise === null) continue;
    const rank = seriesRank(row[columns.series] ?? "");
    const seen = best.get(symbol);
    if (!seen || rank < seen.rank) best.set(symbol, { rank, paise });
  }
  return new Map([...best].map(([symbol, { paise }]) => [symbol, paise]));
}
