import { describe, expect, it } from "vitest";
import { EMPTY_LEDGER, type Ledger } from "./model";
import { draftSpends, entryData, opensMoneyEntry, suggestRepay } from "./entry";

const press = (changes: Partial<Parameters<typeof opensMoneyEntry>[0]> = {}) => ({
  key: "m",
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  repeat: false,
  defaultPrevented: false,
  typing: false,
  dialogOpen: false,
  ...changes,
});

describe("the m key", () => {
  it("opens quick entry alone, outside any field", () => {
    expect(opensMoneyEntry(press())).toBe(true);
  });

  it.each([
    ["q, the Planner's key", { key: "q" }],
    ["Shift+M", { key: "M", shiftKey: true }],
    ["Ctrl+M", { ctrlKey: true }],
    ["Cmd+M", { metaKey: true }],
    ["Alt+M", { altKey: true }],
    ["a held key", { repeat: true }],
    ["a key a page took", { defaultPrevented: true }],
    ["typing in a field", { typing: true }],
    ["with a dialog open", { dialogOpen: true }],
  ])("doesn't for %s", (_, changes) => {
    expect(opensMoneyEntry(press(changes))).toBe(false);
  });
});

const LEDGER: Ledger = {
  ...EMPTY_LEDGER,
  categories: [{ id: "food", name: "Food" }],
  spends: [
    { id: "zing", day: "2027-01-05", amountPaise: 100000, remarks: "zing dinner", kind: "want", categoryId: "food", categoryBy: "you" },
    { id: "paid", day: "2027-01-06", amountPaise: 20000, remarks: "cab to zing", kind: "want", categoryId: null, categoryBy: null },
    { id: "mess", day: "2027-01-07", amountPaise: 3500000, remarks: "mess bill", kind: "father", categoryId: null, categoryBy: null },
    { id: "old", day: "2026-09-01", amountPaise: 5000, remarks: "zing lunch", kind: "need", categoryId: null, categoryBy: null },
  ],
  credits: [
    { id: "c1", day: "2027-01-06", amountPaise: 50000, reason: "Rahul", repaysId: "zing" },
    { id: "c2", day: "2027-01-06", amountPaise: 20000, reason: "Priya", repaysId: "paid" },
  ],
};

describe("what quick entry reads", () => {
  const data = entryData(LEDGER, "2027-01-08");

  it("lists recent expenses of yours with something left to repay, newest first", () => {
    expect(data.repayable).toEqual([{ id: "zing", day: "2027-01-05", remarks: "zing dinner", amountPaise: 100000, leftPaise: 50000 }]);
  });

  it("trains the tagger on expenses that have a category", () => {
    expect(data.history).toEqual([{ remarks: "zing dinner", categoryId: "food", categoryBy: "you", day: "2027-01-05" }]);
    expect(data.categories).toEqual([{ id: "food", name: "Food" }]);
  });
});

describe("the preview's expenses", () => {
  const entries = [
    { amountPaise: 5000, text: "ice cream hall" },
    { amountPaise: 200, text: "canteen" },
  ];
  const categories = [
    { id: "snacks", name: "Snacks" },
    { id: "canteen", name: "Canteen" },
  ];
  const tag = (remarks: string) => (remarks === "canteen" ? "canteen" : null);

  it("takes the tagger's guess and the line's kind", () => {
    expect(draftSpends(entries, "want", {}, tag, categories)).toEqual([
      { amountPaise: 5000, remarks: "ice cream hall", kind: "want", category: null, categoryBy: "guess" },
      { amountPaise: 200, remarks: "canteen", kind: "want", category: "Canteen", categoryBy: "guess" },
    ]);
  });

  it("keeps what you typed as yours, a blank as no category, and an expense's own kind", () => {
    const drafts = draftSpends(entries, null, { 0: { category: " Snacks ", kind: "need" }, 1: { category: "" } }, tag, categories);
    expect(drafts).toEqual([
      { amountPaise: 5000, remarks: "ice cream hall", kind: "need", category: "Snacks", categoryBy: "you" },
      { amountPaise: 200, remarks: "canteen", kind: null, category: null, categoryBy: "you" },
    ]);
  });
});

describe("suggesting what a credit repays", () => {
  const repayable = [
    { id: "cab", day: "2027-01-06", remarks: "cab to zing", amountPaise: 1, leftPaise: 1 },
    { id: "dinner", day: "2027-01-05", remarks: "zing dinner", amountPaise: 1, leftPaise: 1 },
  ];

  it("picks the expense sharing most words", () => {
    expect(suggestRepay("Rahul for zing dinner", repayable)).toBe("dinner");
  });

  it("takes the newest on a tie", () => {
    expect(suggestRepay("zing", repayable)).toBe("cab");
  });

  it("suggests nothing with no shared word, or only short ones", () => {
    expect(suggestRepay("movie ticket", repayable)).toBeNull();
    expect(suggestRepay("to", repayable)).toBeNull();
  });
});
