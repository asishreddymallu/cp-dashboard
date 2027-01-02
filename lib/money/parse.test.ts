import { describe, expect, it } from "vitest";
import { EMPTY_LINE, parseAmountLine, parseSpendLine } from "./parse";

describe("a line of expenses", () => {
  it("splits at each amount: 50 ice cream hall 2 canteen is two expenses", () => {
    expect(parseSpendLine("50 ice cream hall 2 canteen")).toEqual({
      ok: true,
      entries: [
        { amountPaise: 5000, text: "ice cream hall" },
        { amountPaise: 200, text: "canteen" },
      ],
    });
  });

  it("takes one expense with its amount last", () => {
    expect(parseSpendLine("  canteen   50 ")).toEqual({ ok: true, entries: [{ amountPaise: 5000, text: "canteen" }] });
  });

  it("reads rupee signs, grouping and paise", () => {
    expect(parseSpendLine("₹1,200 zing dinner 12.5 chai")).toEqual({
      ok: true,
      entries: [
        { amountPaise: 120000, text: "zing dinner" },
        { amountPaise: 1250, text: "chai" },
      ],
    });
  });

  it("reads a currency mark written apart from the amount", () => {
    expect(parseSpendLine("rs 50 canteen ₹ 20 chai")).toEqual({
      ok: true,
      entries: [
        { amountPaise: 5000, text: "canteen" },
        { amountPaise: 2000, text: "chai" },
      ],
    });
    expect(parseSpendLine("50 rs canteen 20 /- chai")).toEqual({
      ok: true,
      entries: [
        { amountPaise: 5000, text: "canteen" },
        { amountPaise: 2000, text: "chai" },
      ],
    });
  });

  it("leaves words that only contain rs alone", () => {
    expect(parseSpendLine("120 offers rs")).toEqual({ ok: true, entries: [{ amountPaise: 12000, text: "offers rs" }] });
  });

  it("keeps words with digits in them, like 2pc, as words", () => {
    expect(parseSpendLine("40 samosa 2pc")).toEqual({ ok: true, entries: [{ amountPaise: 4000, text: "samosa 2pc" }] });
  });

  it("splits a number inside the words too: the preview shows it before Log", () => {
    const parsed = parseSpendLine("50 biryani 2 samosas");
    expect(parsed.ok && parsed.entries.map((entry) => entry.text)).toEqual(["biryani", "samosas"]);
  });

  it.each([
    ["", EMPTY_LINE],
    ["   ", EMPTY_LINE],
    ["canteen", "Add the amount, like 50 canteen."],
    ["canteen 50 hall", "Start with an amount, like 50 canteen."],
    ["canteen 50 20", "Start with an amount, like 50 canteen."],
    ["50", "Say what ₹50 was for, like 50 canteen."],
    ["50 canteen 20", "Say what ₹20 was for, like 20 canteen."],
    ["0 canteen", "An amount can't be ₹0."],
    ["2000000 car", "₹20,00,000 is over the ₹10,00,000 limit."],
  ])("refuses %j: %s", (line, error) => {
    expect(parseSpendLine(line)).toEqual({ ok: false, error });
  });

  it("refuses words over 120 characters", () => {
    expect(parseSpendLine(`50 ${"x".repeat(121)}`).ok).toBe(false);
  });

  it("logs at most 20 expenses from one line", () => {
    expect(parseSpendLine(Array.from({ length: 20 }, () => "1 tea").join(" ")).ok).toBe(true);
    expect(parseSpendLine(Array.from({ length: 21 }, () => "1 tea").join(" "))).toEqual({ ok: false, error: "One line logs at most 20 expenses." });
  });
});

describe("a line with one amount: a credit, the allowance or the loan", () => {
  it("drops a leading for: 500 for movie ticket is ₹500 movie ticket", () => {
    expect(parseAmountLine("500 for movie ticket", true)).toEqual({ ok: true, entry: { amountPaise: 50000, text: "movie ticket" } });
  });

  it("takes the words before the amount too", () => {
    expect(parseAmountLine("Rahul for zing 500", true)).toEqual({ ok: true, entry: { amountPaise: 50000, text: "Rahul for zing" } });
  });

  it("takes an allowance with no words", () => {
    expect(parseAmountLine("8,000", false)).toEqual({ ok: true, entry: { amountPaise: 800000, text: "" } });
  });

  it.each([
    ["", true, "Type an amount, like 500."],
    ["movie ticket", true, "Add the amount, like 500."],
    ["500 movie 200", true, "This takes one amount at a time."],
    ["for 500 movie", true, "Put the amount first, like 500 for movie ticket."],
    ["500", true, "Say what ₹500 was for, like 500 for movie ticket."],
    ["500 for", true, "Say what ₹500 was for, like 500 for movie ticket."],
    ["0", false, "An amount can't be ₹0."],
  ])("refuses %j: %s", (line, wordsNeeded, error) => {
    expect(parseAmountLine(line, wordsNeeded)).toEqual({ ok: false, error });
  });
});
