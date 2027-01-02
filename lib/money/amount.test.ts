import { describe, expect, it } from "vitest";
import { formatRupees, paiseDecimal, paiseInput, parsePaise } from "./amount";

describe("reading an amount as typed", () => {
  it.each([
    ["50", 5000],
    ["12.5", 1250],
    ["12.50", 1250],
    ["0.05", 5],
    ["₹50", 5000],
    ["₹ 50", 5000],
    ["Rs50", 5000],
    ["rs. 50", 5000],
    ["50/-", 5000],
    ["50rs", 5000],
    ["1,200", 120000],
    ["1,00,000", 10000000],
    ["1,000,000", 100000000],
    ["0", 0],
    ["007", 700],
  ])("reads %s as %i paise, exactly", (text, paise) => {
    expect(parsePaise(text)).toBe(paise);
  });

  it.each(["", "abc", "12.345", "1.2.3", "-50", "5e3", "1,2", ",100", "12.", ".5", "2pc", "50%"])("isn't an amount: %j", (text) => {
    expect(parsePaise(text)).toBeNull();
  });

  it("keeps 0.1 + 0.2 exact: 30 paise, not 30.000000000000004", () => {
    expect((parsePaise("0.1") ?? 0) + (parsePaise("0.2") ?? 0)).toBe(parsePaise("0.3"));
  });

  it("answers a number past any limit for an absurdly long amount, rather than losing digits", () => {
    expect(parsePaise("99999999999999999999")).toBe(Number.MAX_SAFE_INTEGER);
  });
});

describe("showing paise as rupees", () => {
  it.each([
    [5000, "₹50"],
    [1250, "₹12.50"],
    [5, "₹0.05"],
    [0, "₹0"],
    [100000, "₹1,000"],
    [10000000, "₹1,00,000"],
    [100000000, "₹10,00,000"],
    [12345678900, "₹12,34,56,789"],
    [-32000, "−₹320"],
  ])("shows %i paise as %s, with Indian grouping", (paise, text) => {
    expect(formatRupees(paise)).toBe(text);
  });

  it.each([
    [5000, "50"],
    [1250, "12.5"],
    [1205, "12.05"],
    [-1250, "-12.5"],
  ])("writes %i paise for a spreadsheet as %s", (paise, text) => {
    expect(paiseDecimal(paise)).toBe(text);
  });

  it.each([
    [5000, "50"],
    [1250, "12.50"],
  ])("fills an amount field with %i paise as %s", (paise, text) => {
    expect(paiseInput(paise)).toBe(text);
  });
});
