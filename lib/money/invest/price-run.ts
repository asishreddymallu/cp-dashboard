import { unzipSync, strFromU8 } from "fflate";
import { istDay } from "@/lib/date";
import type { FetchFn } from "@/lib/probe/run";
import { replay } from "./lots";
import { bhavcopyUrl, EQUITY_LIST_URL, ETF_LIST_URL, mergeSymbolLists, parseBhavcopy, parseEquityList, parseEtfList } from "./nse";
import type { CloseRow, PriceStore, QuoteRow, RunInputs } from "./price-store";
import { due, missingDays, shutToday } from "./schedule";
import { closeBefore, parseYahooChart, YAHOO_USER_AGENT, yahooChartUrl } from "./yahoo";

/*
 * One price run (docs/MONEY.md, round 2), for the schedule: whatever is due
 * (lib/money/invest/schedule.ts), one run at a time. Each step's outcome goes
 * into the run's summary; any step's error makes the run not ok, which the
 * pages show as a stale warning with the error.
 */

export interface PriceRunDeps {
  store: PriceStore;
  fetchFn: FetchFn;
  now: number;
  /** Waits between NSE's files; tests pass one that doesn't. */
  pause: (ms: number) => Promise<void>;
}

type StepResult = Record<string, unknown> & { error?: string };

export type PriceRun =
  | { status: "busy" }
  | { status: "done"; ok: boolean; error?: string; steps: Record<string, StepResult> };

const TIMEOUT_MS = 15_000;
const BETWEEN_FILES_MS = 1_000;
/** Fewer than this in NSE's lists means the file wasn't the list. */
const MIN_EQUITIES = 1000;
const MIN_ETFS = 50;
/** The most Yahoo is asked in one run. */
const MAX_YAHOO = 50;
/** How long one step asks Yahoo before leaving the rest to the next run: the route has 60 s in all. */
const YAHOO_BUDGET_MS = 30_000;
/** Earlier days' files that fail in a row before the rest wait for the next run: NSE is likely down. */
const HISTORY_FAILURES = 2;

/** NSE's day files are about 200 KB zipped and 650 KB unzipped: anything far past that isn't one. */
const MAX_FILE_BYTES = 20_000_000;
const MAX_UNZIPPED_BYTES = 100_000_000;

/** A fixed source's reply; a redirect elsewhere is refused rather than followed. */
function get(deps: PriceRunDeps, url: string): Promise<Response> {
  return deps.fetchFn(url, { headers: { "user-agent": YAHOO_USER_AGENT }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
}

const failure = (error: unknown) => (error instanceof Error ? error.message : String(error));

export async function runPrices(deps: PriceRunDeps): Promise<PriceRun> {
  if (!(await deps.store.acquireLease(deps.now))) return { status: "busy" };
  try {
    const read = await deps.store.inputs();
    if (!read.ok) return await finish(deps, { inputs: { error: read.error } }, null);
    const inputs = read.value;
    const today = istDay(deps.now);
    const closed = await deps.store.closesOn(today);
    if (!closed.ok) return await finish(deps, { inputs: { error: closed.error } }, null);
    const held = heldSymbols(inputs);
    const traded = new Set(inputs.trades.map((trade) => trade.symbol));
    const closedToday = new Set([...closed.value.keys()].filter((symbol) => held.includes(symbol)));
    const plan = due({ now: deps.now, symbolsAt: inputs.symbolsAt, held, today: inputs.marketDays.get(today) ?? null, closedToday });

    const steps: Record<string, StepResult> = {};
    let symbolsAt: number | null = null;
    if (plan.symbols) {
      steps.symbols = await refreshSymbols(deps);
      if (!steps.symbols.error) symbolsAt = deps.now;
    }
    if (plan.quotes) steps.quotes = await fetchQuotes(deps, held);
    if (plan.provisional) steps.provisional = await fetchYahooCloses(deps, held.filter((symbol) => !closedToday.has(symbol)), today);
    if (plan.official) steps.official = await readOfficial(deps, today, traded, closedToday);
    const days = missingDays({ now: deps.now, trades: inputs.trades, nseCloses: inputs.nseCloses, marketDays: inputs.marketDays });
    if (days.length > 0) steps.history = await readHistory(deps, days, traded);
    return await finish(deps, steps, symbolsAt);
  } finally {
    await deps.store.releaseLease();
  }
}

/** The symbols held now, after every trade, split and bonus. */
function heldSymbols(inputs: RunInputs): string[] {
  const replayed = replay(inputs.trades, inputs.actions);
  if (!replayed.ok) return [...new Set(inputs.trades.map((trade) => trade.symbol))];
  return [...replayed.positions.values()].filter((position) => position.quantity > 0).map((position) => position.symbol).toSorted();
}

/**
 * Records the run. Any step's error is kept and makes the reply not ok; but
 * only the current prices' steps make the pages' prices stale: an earlier
 * day's file that failed leaves today's prices as good as they were.
 */
async function finish(deps: PriceRunDeps, steps: Record<string, StepResult>, symbolsAt: number | null): Promise<PriceRun> {
  const failed = Object.entries(steps).filter(([, result]) => result.error);
  const error = failed.length > 0 ? failed.map(([step, result]) => `${step}: ${result.error}`).join(" · ") : null;
  const current = failed.every(([step]) => step === "history");
  const saved = await deps.store.finishRun({ at: deps.now, ok: current, error, summary: steps, symbolsAt });
  const all = saved.ok ? error : [error, `saving the run: ${saved.error}`].filter(Boolean).join(" · ");
  return all ? { status: "done", ok: false, error: all, steps } : { status: "done", ok: true, steps };
}

async function refreshSymbols(deps: PriceRunDeps): Promise<StepResult> {
  try {
    const [equityReply, etfReply] = await Promise.all([get(deps, EQUITY_LIST_URL), get(deps, ETF_LIST_URL)]);
    if (!equityReply.ok || !etfReply.ok) return { error: `NSE's lists answered ${equityReply.status} and ${etfReply.status}.` };
    const equities = parseEquityList(await equityReply.text());
    const etfs = parseEtfList(await etfReply.text());
    if (equities.length < MIN_EQUITIES || etfs.length < MIN_ETFS) {
      return { error: `NSE's lists had only ${equities.length} stocks and ${etfs.length} ETFs: not saved.` };
    }
    const saved = await deps.store.saveSymbols(mergeSymbolLists(equities, etfs), deps.now);
    return saved.ok ? { equities: equities.length, etfs: etfs.length } : { error: saved.error };
  } catch (error: unknown) {
    return { error: `NSE's lists: ${failure(error)}` };
  }
}

/** Yahoo's chart for each symbol, stopping at a 429 or a network failure. */
async function charts(deps: PriceRunDeps, symbols: readonly string[]) {
  const found: { symbol: string; chart: Extract<ReturnType<typeof parseYahooChart>, { ok: true }>["chart"] }[] = [];
  const problems: string[] = [];
  const started = Date.now();
  for (const symbol of symbols.slice(0, MAX_YAHOO)) {
    if (Date.now() - started > YAHOO_BUDGET_MS) {
      problems.push("Yahoo was slow: the rest wait for the next run.");
      break;
    }
    try {
      const reply = await get(deps, yahooChartUrl(symbol));
      if (reply.status === 429) {
        problems.push("Yahoo answered 429 (too many requests): stopped for this run.");
        break;
      }
      if (!reply.ok) {
        problems.push(`${symbol}: Yahoo answered ${reply.status}.`);
        continue;
      }
      const parsed = parseYahooChart(await reply.json());
      if (parsed.ok) found.push({ symbol, chart: parsed.chart });
      else problems.push(`${symbol}: ${parsed.error}`);
    } catch (error: unknown) {
      problems.push(`${symbol}: ${failure(error)}`);
      break;
    }
  }
  return { found, error: problems.length > 0 ? problems.join(" ") : undefined };
}

async function fetchQuotes(deps: PriceRunDeps, held: readonly string[]): Promise<StepResult> {
  const { found, error } = await charts(deps, held);
  const rows: QuoteRow[] = found.map(({ symbol, chart }) => ({
    symbol,
    pricePaise: chart.pricePaise,
    prevClosePaise: closeBefore(chart, istDay(chart.marketAt)),
    marketAt: chart.marketAt,
  }));
  const saved = rows.length > 0 ? await deps.store.saveQuotes(rows, deps.now) : { ok: true as const };
  const problems = [error, saved.ok ? undefined : saved.error].filter(Boolean).join(" ");
  return { prices: rows.length, ...(problems ? { error: problems } : {}) };
}

async function fetchYahooCloses(deps: PriceRunDeps, symbols: readonly string[], today: string): Promise<StepResult> {
  const { found, error } = await charts(deps, symbols);
  const rows: CloseRow[] = found.flatMap(({ symbol, chart }) => {
    const close = chart.closes.find((each) => each.day === today);
    return close ? [{ symbol, day: today, closePaise: close.closePaise, source: "yahoo" as const }] : [];
  });
  const saved = rows.length > 0 ? await deps.store.saveCloses(rows, deps.now) : { ok: true as const };
  const problems = [error, saved.ok ? undefined : saved.error].filter(Boolean).join(" ");
  return { closes: rows.length, ...(problems ? { error: problems } : {}) };
}

type FileRead = { kind: "read"; closes: Map<string, number> } | { kind: "none" } | { kind: "error"; error: string };

/** The day's NSE price file: its closes of `wanted`, none when NSE has no file for the day, or why it failed. */
async function readFile(deps: PriceRunDeps, day: string, wanted: ReadonlySet<string>): Promise<FileRead> {
  const { url, format } = bhavcopyUrl(day);
  try {
    const reply = await get(deps, url);
    if (reply.status === 404) return { kind: "none" };
    if (!reply.ok) return { kind: "error", error: `NSE answered ${reply.status} for ${day}.` };
    if (Number(reply.headers.get("content-length") ?? 0) > MAX_FILE_BYTES) return { kind: "error", error: `NSE's file for ${day} was far larger than a day's prices.` };
    const bytes = new Uint8Array(await reply.arrayBuffer());
    if (bytes.length > MAX_FILE_BYTES) return { kind: "error", error: `NSE's file for ${day} was far larger than a day's prices.` };
    const files = unzipSync(bytes, { filter: (file) => file.originalSize <= MAX_UNZIPPED_BYTES });
    const csv = Object.values(files)[0];
    if (!csv) return { kind: "error", error: `NSE's file for ${day} was empty.` };
    return { kind: "read", closes: parseBhavcopy(strFromU8(csv), format, wanted) };
  } catch (error: unknown) {
    return { kind: "error", error: `NSE's file for ${day}: ${failure(error)}` };
  }
}

const closeRows = (closes: ReadonlyMap<string, number>, day: string): CloseRow[] =>
  [...closes].map(([symbol, closePaise]) => ({ symbol, day, closePaise, source: "nse" as const }));

async function readOfficial(deps: PriceRunDeps, today: string, traded: ReadonlySet<string>, closedToday: ReadonlySet<string>): Promise<StepResult> {
  const file = await readFile(deps, today, traded);
  if (file.kind === "error") return { error: file.error };
  if (file.kind === "none") {
    if (!shutToday(deps.now, closedToday)) return { waiting: true };
    const saved = await deps.store.saveMarketDay(today, false, deps.now);
    return saved.ok ? { shut: true } : { error: saved.error };
  }
  const saved = await deps.store.saveCloses(closeRows(file.closes, today), deps.now);
  if (!saved.ok) return { error: saved.error };
  const marked = await deps.store.saveMarketDay(today, true, deps.now);
  return marked.ok ? { closes: file.closes.size } : { error: marked.error };
}

/** Earlier days' files, newest first. A day that fails is passed over, so it never holds up the older ones. */
async function readHistory(deps: PriceRunDeps, days: readonly string[], traded: ReadonlySet<string>): Promise<StepResult> {
  let read = 0;
  let shut = 0;
  const errors: string[] = [];
  let inARow = 0;
  for (const [index, day] of days.entries()) {
    if (index > 0) await deps.pause(BETWEEN_FILES_MS);
    const file = await readFile(deps, day, traded);
    if (file.kind === "error") {
      errors.push(file.error);
      inARow += 1;
      if (inARow >= HISTORY_FAILURES) break;
      continue;
    }
    inARow = 0;
    const saved = file.kind === "read" ? await deps.store.saveCloses(closeRows(file.closes, day), deps.now) : { ok: true as const };
    if (!saved.ok) return { days: read, shut, error: saved.error };
    // A past weekday with no file had no trading.
    const marked = await deps.store.saveMarketDay(day, file.kind === "read", deps.now);
    if (!marked.ok) return { days: read, shut, error: marked.error };
    if (file.kind === "read") read += 1;
    else shut += 1;
  }
  return errors.length > 0 ? { days: read, shut, error: errors.join(" ") } : { days: read, shut };
}
