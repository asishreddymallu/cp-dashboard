import { describe, expect, test, vi } from "vitest";
import { renderHtml, textOf } from "@/test/render";
import type { Spend } from "@/lib/money/model";
import { EMPTY_LEDGER } from "@/lib/money/model";
import { monthStats } from "@/lib/money/stats";
import { PurposeSwitch, RepaysField, SpendPreview } from "./entry-fields";
import { KindChip, KindSwitch } from "./kind-chip";
import { MoneyEntry } from "./money-entry";
import { MoneyEntryButton } from "./money-entry-button";
import { TodaySpendingCard } from "./today-spending-card";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const reply = async () => ({ ok: true as const, id: "x" });
const ACTIONS = { logSpends: reply, saveCredit: reply, saveAllowance: reply, saveLoanMove: reply };
const readData = async () => ({ ok: true as const, data: { categories: [], history: [], repayable: [] } });
const TRADE = { readData: async () => ({ ok: true as const, data: { held: [], loans: [] } }), search: async () => ({ ok: true as const, rows: [] }), save: reply };

describe("MoneyEntry", () => {
  test("is a dialog labelled by its heading, with its six tabs and a labelled line field", () => {
    const html = renderHtml(<MoneyEntry readData={readData} actions={ACTIONS} trade={TRADE} />);
    const labelledBy = /<dialog[^>]*aria-labelledby="([^"]+)"/.exec(html)?.[1];
    expect(html).toMatch(new RegExp(`<h2 id="${labelledBy}"[^>]*>Log money</h2>`));
    expect(textOf(html)).toContain("SpendCreditAllowanceBorrowedRepaidTrade");
    const lineId = /<input[^>]*id="([^"]+)"[^>]*placeholder="50 ice cream hall 2 canteen"/.exec(html)?.[1];
    expect(html).toMatch(new RegExp(`<label for="${lineId}"[^>]*>Spend: one line</label>`));
    expect(textOf(html)).toContain("NeedWantFather");
  });
});

describe("MoneyEntryButton", () => {
  test("says it answers to m", () => {
    expect(renderHtml(<MoneyEntryButton className="x">Log</MoneyEntryButton>)).toContain('aria-keyshortcuts="m"');
  });
});

describe("the kind chip and switch", () => {
  test("always carry the word", () => {
    expect(textOf(renderHtml(<KindChip kind="father" />))).toBe("Father");
    const html = renderHtml(<KindSwitch label="Kind" value="want" onChange={() => {}} />);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Want</);
    expect(html).toContain('aria-label="Kind"');
  });
});

describe("the entry fields", () => {
  test("the preview lists each expense with its category, labelled, and says which are guesses", () => {
    const html = renderHtml(
      <SpendPreview
        idPrefix="p"
        categories={[{ id: "c", name: "Canteen" }]}
        onChange={() => {}}
        drafts={[
          { amountPaise: 5000, remarks: "ice cream hall", kind: "want", category: null, categoryBy: "guess" },
          { amountPaise: 200, remarks: "canteen", kind: "want", category: "Canteen", categoryBy: "guess" },
        ]}
      />,
    );
    const text = textOf(html);
    expect(text).toContain("₹50ice cream hall");
    expect(text).toContain("Category for canteen");
    expect(text).toContain("guessed from your history");
    expect(html).toContain('aria-label="Kind for canteen"');
  });

  test("the repays field offers a suggested expense with Link it", () => {
    const repayable = [{ id: "z", day: "2027-01-05", remarks: "zing dinner", amountPaise: 100000, leftPaise: 50000 }];
    const text = textOf(renderHtml(<RepaysField idPrefix="r" repayable={repayable} value="" onChange={() => {}} suggestion="z" />));
    expect(text).toContain("zing dinner · Tue 5 Jan · ₹500 left of ₹1,000");
    expect(text).toContain("Looks like it repays zing dinner (Tue 5 Jan).Link it");
  });

  test("the purpose switch names both purposes", () => {
    expect(textOf(renderHtml(<PurposeSwitch id="p" value={null} onChange={() => {}} />))).toBe("ForInvestingOther");
  });
});

const spend = (id: string, rupees: number): Spend => ({ id, day: "2027-01-05", amountPaise: rupees * 100, remarks: id, kind: "need", categoryId: null, categoryBy: null });

describe("TodaySpendingCard", () => {
  test("shows what's left this month, today's expenses newest first, and Log spending", () => {
    const ledger = { ...EMPTY_LEDGER, spends: [spend("chai", 20), spend("canteen", 50)], allowances: [{ id: "a", day: "2027-01-01", amountPaise: 800000, note: null }] };
    const html = renderHtml(<TodaySpendingCard month={monthStats(ledger, "2027-01")} today={ledger.spends} />);
    const text = textOf(html);
    expect(text).toContain("Spending · Jan₹7,930 left");
    expect(text).toMatch(/₹50canteenNeed₹20chaiNeed/);
    expect(text).toContain("Spent ₹70 this month");
    expect(html).toContain('href="/spending/2027-01"');
    expect(html).toContain('aria-keyshortcuts="m"');
  });

  test("says when the month is over, in words, and when nothing's logged today", () => {
    const ledger = { ...EMPTY_LEDGER, spends: [spend("books", 320)] };
    const text = textOf(renderHtml(<TodaySpendingCard month={monthStats(ledger, "2027-01")} today={[]} />));
    expect(text).toContain("Over by ₹320");
    expect(text).toContain("Nothing logged today.");
  });

  test("counts the rest of today past five", () => {
    const today = ["a", "b", "c", "d", "e", "f", "g"].map((id) => spend(id, 1));
    expect(textOf(renderHtml(<TodaySpendingCard month={monthStats({ ...EMPTY_LEDGER, spends: today }, "2027-01")} today={today} />))).toContain("2 more today");
  });
});
