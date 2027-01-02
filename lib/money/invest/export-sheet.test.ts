import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { istDayAt } from "@/lib/date";
import { writeXlsx } from "../xlsx";
import { investmentsSheet } from "./export-sheet";
import { EMPTY_PORTFOLIO, type Portfolio } from "./model";

const NOW = istDayAt("2027-02-05", 18, 0);
const PORTFOLIO: Portfolio = {
  ...EMPTY_PORTFOLIO,
  symbols: [{ symbol: "NIFTYBEES", isin: null, name: "Nifty 50 ETF", kind: "etf", series: null, listed: true }],
  trades: [
    { id: "b", day: "2027-01-04", symbol: "NIFTYBEES", side: "buy", quantity: 10, pricePaise: 28926, chargesPaise: 1593, note: null, loanId: "loan", createdAt: 1 },
    { id: "s", day: "2027-02-02", symbol: "NIFTYBEES", side: "sell", quantity: 4, pricePaise: 29500, chargesPaise: 1200, note: null, loanId: null, createdAt: 2 },
  ],
  dividends: [{ id: "d", symbol: "NIFTYBEES", day: "2027-01-20", amountPaise: 1200, note: null }],
  actions: [{ id: "a", symbol: "NIFTYBEES", day: "2027-01-10", kind: "bonus", perHeld: 2, newShares: 1, note: null }],
  closes: [
    { symbol: "NIFTYBEES", day: "2027-01-29", closePaise: 20000, source: "nse" },
    { symbol: "NIFTYBEES", day: "2027-02-04", closePaise: 21000, source: "nse" },
  ],
};

const cellsOf = (row: readonly { kind: string }[]) =>
  row.map((cell) => {
    const value = cell as { kind: string; value?: unknown; decimal?: unknown; day?: unknown; rate?: unknown };
    return value.kind === "blank" ? "" : String(value.value ?? value.decimal ?? value.day ?? (typeof value.rate === "number" ? value.rate.toFixed(4) : ""));
  });

describe("investmentsSheet", () => {
  it("lists the period's trades, dividends and bonus issues by day, the charges paid, then the holdings at its end", () => {
    const sheet = investmentsSheet(PORTFOLIO, { within: (day) => day.startsWith("2027-01"), endDay: "2027-01-31" }, NOW);
    expect(sheet.name).toBe("Investments");
    expect(sheet.columns.map((column) => column.header)).toEqual(["Date", "Symbol", "Name", "Type", "Shares", "Price", "Charges", "Amount", "Paid with", ""]);
    expect(sheet.rows.map(cellsOf)).toEqual([
      ["2027-01-04", "NIFTYBEES", "Nifty 50 ETF", "Buy", "10", "289.26", "15.93", "2908.53", "Family loan"],
      ["2027-01-10", "NIFTYBEES", "Nifty 50 ETF", "Bonus: 1 for every 2", "", "", "", "", ""],
      ["2027-01-20", "NIFTYBEES", "Nifty 50 ETF", "Dividend", "", "", "", "12", ""],
      ["", "Charges paid", "", "", "", "", "15.93"],
      [],
      ["2027-01-31", "Holdings on this day"],
      ["", "Symbol", "Name", "Average cost", "Shares", "Price", "Cost", "Value", "P&L %", "Charges on these"],
      // 15 shares (10 bought, 5 bonus) at the last close on or before 31 Jan.
      ["", "NIFTYBEES", "Nifty 50 ETF", "193.9", "15", "200", "2908.53", "3000", "0.0314", "15.93"],
    ]);
  });

  it("values a period that runs to today at the latest prices, and leaves out holdings when nothing's held", () => {
    const now = investmentsSheet(PORTFOLIO, { within: () => true, endDay: "2027-02-05" }, NOW);
    // 4 of the 10 bought sold first in, first out: 6 bought (₹1,745.12, with ₹9.56 of the charges) and 5 bonus (₹0) remain.
    expect(cellsOf(now.rows.at(-1) ?? [])).toEqual(["", "NIFTYBEES", "Nifty 50 ETF", "158.65", "11", "210", "1745.12", "2310", "0.3237", "9.56"]);
    expect(now.rows.map(cellsOf)).toContainEqual(["", "Charges paid", "", "", "", "", "27.93"]);
    const before = investmentsSheet(PORTFOLIO, { within: (day) => day.startsWith("2026"), endDay: "2026-12-31" }, NOW);
    expect(before.rows).toEqual([]);
  });

  it("writes shares as whole numbers and P&L as a percent, both with number formats", () => {
    const files = unzipSync(writeXlsx([investmentsSheet(PORTFOLIO, { within: () => true, endDay: "2027-02-05" }, NOW)]));
    const sheet = strFromU8(files["xl/worksheets/sheet1.xml"] ?? new Uint8Array());
    expect(sheet).toContain('<c r="E2" s="4"><v>10</v></c>');
    expect(sheet).toContain('<c r="I10" s="5"><v>0.323691</v></c>');
    const styles = strFromU8(files["xl/styles.xml"] ?? new Uint8Array());
    expect(styles).toContain('<cellXfs count="6">');
    expect(styles).toContain('<xf numFmtId="10"');
  });
});
