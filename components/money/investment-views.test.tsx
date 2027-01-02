import { describe, expect, test, vi } from "vitest";
import { renderHtml, textOf } from "@/test/render";
import { istDayAt, MINUTE_MS } from "@/lib/date";
import { EMPTY_PORTFOLIO, EMPTY_PRICE_STATE, type Portfolio } from "@/lib/money/invest/model";
import { allocationOf, investmentsOf } from "@/lib/money/invest/views";
import { ActionList, DividendList, TradeList } from "./investment-activity";
import { AllocationList, HoldingsList, InvestTiles, LoanFundedNote, PriceStatus, Signed } from "./investment-views";
import { TodayInvestmentsCard } from "./today-investments-card";
import { EMPTY_TRADE, TradeFields } from "./trade-fields";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }), usePathname: () => "/investments" }));

const NOW = istDayAt("2027-01-06", 12, 0);
const reply = async () => ({ ok: true as const, id: "x" });
const search = async () => ({ ok: true as const, rows: [] });
const PORTFOLIO: Portfolio = {
  ...EMPTY_PORTFOLIO,
  symbols: [{ symbol: "NIFTYBEES", isin: null, name: "Nifty 50 ETF", kind: "etf", series: null, listed: true }],
  trades: [{ id: "b", day: "2027-01-04", symbol: "NIFTYBEES", side: "buy", quantity: 10, pricePaise: 28000, chargesPaise: 1000, note: "first", loanId: "loan", createdAt: 1 }],
  dividends: [{ id: "d", symbol: "NIFTYBEES", day: "2027-01-05", amountPaise: 500, note: null }],
  actions: [{ id: "a", symbol: "NIFTYBEES", day: "2027-01-05", kind: "bonus", perHeld: 2, newShares: 1, note: null }],
  closes: [{ symbol: "NIFTYBEES", day: "2027-01-04", closePaise: 28500, source: "nse" }],
  quotes: [{ symbol: "NIFTYBEES", pricePaise: 29000, prevClosePaise: 28500, marketAt: istDayAt("2027-01-06", 11, 50), source: "yahoo", fetchedAt: NOW }],
  state: { lastRunAt: NOW - 5 * MINUTE_MS, lastOkAt: NOW - 5 * MINUTE_MS, lastError: null, symbolsAt: NOW },
};
const investments = investmentsOf(PORTFOLIO, NOW);

describe("Signed", () => {
  test("carries a sign and an arrow, never colour alone", () => {
    expect(textOf(renderHtml(<Signed paise={120000} rate={0.1} />))).toBe("▲+₹1,200+10.00%");
    expect(renderHtml(<Signed paise={-500} />)).toContain("text-bad");
    expect(textOf(renderHtml(<Signed paise={-500} />))).toBe("▼−₹5");
    expect(textOf(renderHtml(<Signed paise={0} />))).toBe("₹0");
  });
});

describe("PriceStatus", () => {
  const latest = { day: "2027-01-06", at: istDayAt("2027-01-06", 11, 50) };

  test("says when the prices are from when the runs are going through", () => {
    expect(textOf(renderHtml(<PriceStatus state={PORTFOLIO.state} latest={latest} now={NOW} />))).toBe("Prices as of 11:50 today · NSE’s close replaces Yahoo’s each trading day at about 16:35.");
  });

  test("warns, with an icon and the error, when the last run failed", () => {
    const state = { ...PORTFOLIO.state, lastRunAt: NOW - MINUTE_MS, lastOkAt: NOW - 20 * MINUTE_MS, lastError: "quotes: Yahoo answered 429." };
    const html = renderHtml(<PriceStatus state={state} latest={latest} now={NOW} />);
    expect(html).toContain('role="status"');
    expect(html).toContain("<svg");
    expect(textOf(html)).toBe("Prices may be out of date: the last fetch that went through was at 11:40 today. Prices as of 11:50 today.quotes: Yahoo answered 429.");
  });

  test("says when no run has gone through yet", () => {
    expect(textOf(renderHtml(<PriceStatus state={EMPTY_PRICE_STATE} latest={null} now={NOW} />))).toContain("Prices haven't been fetched yet");
  });
});

describe("the Investments page's parts", () => {
  test("tiles show invested, value, P&L, the day's change and the return so far, with booked profit and dividends", () => {
    const text = textOf(renderHtml(<InvestTiles summary={investments.summary} today="2027-01-06" />));
    expect(text).toContain("Invested₹2,810");
    expect(text).toContain("Current value₹4,350");
    expect(text).toContain("P&L▲+₹1,540+54.80%");
    expect(text).toContain("Today▲+₹75");
    expect(text).toContain("Return so far");
    expect(text).toContain("Charges paid, FY 2026–27₹10");
    expect(text).toContain("Booked ₹0 · dividends ₹5 · charges ₹10 all time · the yearly rate shows once your first buy is 90 days old");
  });

  test("holdings list each one's figures, labelled", () => {
    const text = textOf(renderHtml(<HoldingsList holdings={investments.holdings} today="2027-01-06" />));
    expect(text).toBe("NIFTYBEESNifty 50 ETF · 11:50 todayShares15Avg cost₹187.33Price₹290Value₹4,350P&L▲+₹1,540+54.80%Day▲+₹75Charges₹10");
  });

  test("allocation gives each holding's share", () => {
    expect(textOf(renderHtml(<AllocationList rows={allocationOf(investments.holdings)} />))).toBe("NIFTYBEES Nifty 50 ETF₹4,350 100.0%");
    expect(textOf(renderHtml(<AllocationList rows={[]} />))).toBe("Nothing held.");
  });

  test("the loan's line says what its shares are worth now, and hides with none", () => {
    expect(textOf(renderHtml(<LoanFundedNote funded={{ costPaise: 281000, valuePaise: 435000 }} />))).toBe("Invested from the loan, now worth₹4,350Cost ₹2,810 · ▲+₹1,540");
    expect(renderHtml(<LoanFundedNote funded={{ costPaise: 0, valuePaise: 0 }} />)).toBe("");
  });

  test("activity lists trades, dividends and bonus issues, each with Edit and Delete", () => {
    const data = { held: [], loans: [] };
    const trades = textOf(renderHtml(<TradeList trades={PORTFOLIO.trades} names={new Map([["NIFTYBEES", "Nifty 50 ETF"]])} today="2027-01-06" data={data} search={search} actions={{ save: reply, remove: reply }} />));
    expect(trades).toBe("−₹2,810Bought 10 NIFTYBEES at ₹280Mon 4 Jan · Nifty 50 ETF · charges ₹10 · paid with the family loan · firstEditDelete");
    expect(textOf(renderHtml(<DividendList dividends={PORTFOLIO.dividends} today="2027-01-06" symbols={["NIFTYBEES"]} actions={{ save: reply, remove: reply }} />))).toBe("Add a dividend+₹5Dividend from NIFTYBEESTue 5 JanEditDelete");
    expect(textOf(renderHtml(<ActionList items={PORTFOLIO.actions} today="2027-01-06" symbols={["NIFTYBEES"]} actions={{ save: reply, remove: reply }} />))).toBe("Add a split or bonusNIFTYBEESBonus: 1 for every 2From Tue 5 JanEditDelete");
  });
});

describe("TradeFields", () => {
  test("labels every field, and offers Paid with only for a buy when there's an investing borrowing", () => {
    const loans = [{ id: "l1", day: "2027-01-02", amountPaise: 2000000, note: "index fund" }];
    const html = renderHtml(<TradeFields idPrefix="t" value={EMPTY_TRADE} onChange={() => {}} data={{ held: [], loans }} search={search} />);
    for (const label of ["NSE symbol", "Shares", "Price of one \\(₹\\)", "Charges \\(₹, optional\\)", "Paid with", "Note \\(optional\\)"]) {
      expect(html).toMatch(new RegExp(`<label for="t-trade-[a-z]+"[^>]*>${label}</label>`));
    }
    expect(textOf(html)).toContain("Family loan: ₹20,000 on Sat 2 Jan · index fund");
    const selling = renderHtml(<TradeFields idPrefix="t" value={{ ...EMPTY_TRADE, side: "sell" }} onChange={() => {}} data={{ held: [{ symbol: "TCS", name: "TCS", quantity: 2 }], loans }} search={search} />);
    expect(selling).not.toContain("Paid with");
    expect(selling).toContain('<option value="TCS">TCS · 2 held</option>');
  });
});

describe("TodayInvestmentsCard", () => {
  test("shows the value and the day's change", () => {
    const text = textOf(renderHtml(<TodayInvestmentsCard summary={investments.summary} state={PORTFOLIO.state} held={1} now={NOW} />));
    expect(text).toContain("Investments1 held₹4,350▲+₹75 today · P&L ▲+₹1,540+54.80%");
    expect(text).toContain("Log trade");
  });

  test("warns when the prices may be out of date, and says when nothing's held", () => {
    const stale = { ...PORTFOLIO.state, lastOkAt: NOW - 60 * MINUTE_MS, lastRunAt: NOW - 60 * MINUTE_MS };
    expect(textOf(renderHtml(<TodayInvestmentsCard summary={investments.summary} state={stale} held={1} now={NOW} />))).toContain("Prices may be out of date");
    expect(textOf(renderHtml(<TodayInvestmentsCard summary={investments.summary} state={PORTFOLIO.state} held={0} now={NOW} />))).toContain("Nothing held. Log a buy, and Kernel fetches its price.");
  });
});
