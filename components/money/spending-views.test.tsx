import { describe, expect, test, vi } from "vitest";
import { renderHtml, textOf } from "@/test/render";
import { EMPTY_LEDGER, type Ledger, type Spend } from "@/lib/money/model";
import { monthStats, yearStats } from "@/lib/money/stats";
import { dayGroups } from "@/lib/money/views";
import { CategoryManager } from "./category-manager";
import { CreditList } from "./credit-list";
import { DownloadLink } from "./download-link";
import { LoanMonths, OutstandingTile } from "./loan-views";
import { CategoryBreakdown, MoneyTiles, MonthGrid } from "./money-stats";
import { NoteList } from "./note-list";
import { SpendList } from "./spend-list";
import { UndoBar } from "./undo-bar";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }), usePathname: () => "/spending" }));

const reply = async () => ({ ok: true as const, id: "x" });
const spend = (id: string, day: string, rupees: number, categoryId: string | null = null): Spend => ({
  id,
  day,
  amountPaise: rupees * 100,
  remarks: id,
  kind: "want",
  categoryId,
  categoryBy: categoryId === null ? null : "you",
});

const LEDGER: Ledger = {
  ...EMPTY_LEDGER,
  categories: [{ id: "food", name: "Food" }],
  spends: [spend("zing dinner", "2027-01-05", 1000, "food"), spend("books", "2027-01-07", 300)],
  credits: [{ id: "c", day: "2027-01-06", amountPaise: 50000, reason: "Rahul", repaysId: "zing dinner" }],
  allowances: [{ id: "a", day: "2027-01-01", amountPaise: 800000, note: "January" }],
};

describe("the month's numbers", () => {
  test("show spent, Need, Want, Father, credits, allowance and what's left, or Over", () => {
    expect(textOf(renderHtml(<MoneyTiles stats={monthStats(LEDGER, "2027-01")} />))).toBe("Spent₹800Need₹0Want₹800Father₹0Credits₹0Allowance₹8,000Left₹7,200");
    expect(textOf(renderHtml(<MoneyTiles stats={monthStats({ ...LEDGER, allowances: [] }, "2027-01")} />))).toContain("Over₹800");
  });
});

describe("the year's months", () => {
  test("link each month so far, mark this one, and mute those to come", () => {
    const html = renderHtml(<MonthGrid months={yearStats(LEDGER, 2027).months} current="2027-02" />);
    const text = textOf(html);
    expect(text).toContain("January₹800₹7,200 left");
    expect(text).toContain("February₹0Nothing logged");
    expect(text).toContain("MarchTo come");
    expect(html).toContain('href="/spending/2027-01"');
    expect(html).toMatch(/aria-current="date"[^>]*href="\/spending\/2027-02"|href="\/spending\/2027-02"[^>]*aria-current="date"/);
    expect(html).not.toContain('href="/spending/2027-03"');
  });
});

describe("the category breakdown", () => {
  test("lists categories biggest first with shares, the untagged linked to the filter", () => {
    const html = renderHtml(<CategoryBreakdown byCategory={monthStats(LEDGER, "2027-01").byCategory} categories={LEDGER.categories} untaggedHref="/spending/2027-01?untagged=1" />);
    expect(textOf(html)).toContain("Food₹500 62.5%");
    expect(textOf(html)).toContain("Untagged₹300 37.5%");
    expect(html).toContain('href="/spending/2027-01?untagged=1"');
  });

  test("says when nothing's spent", () => {
    expect(textOf(renderHtml(<CategoryBreakdown byCategory={new Map()} categories={[]} />))).toBe("Nothing spent yet.");
  });
});

describe("the month's lists", () => {
  test("expenses by day, with category or Untagged, repayments, and labelled Edit and Delete", () => {
    const html = renderHtml(
      <SpendList
        groups={dayGroups(LEDGER.spends, "2027-01")}
        categories={LEDGER.categories}
        repaid={{ "zing dinner": 50000 }}
        today="2027-01-08"
        actions={{ save: reply, remove: reply, log: reply }}
      />,
    );
    const text = textOf(html);
    expect(text).toMatch(/^Thu 7 Jan₹300₹300booksUntaggedWant/);
    expect(text).toContain("Tue 5 Jan₹1,000₹1,000zing dinnerFood · ₹500 repaid by friendsWant");
    expect(html).toContain('aria-label="Edit “books”, ₹300"');
    expect(html).toContain('aria-label="Delete “books”, ₹300"');
  });

  test("credits with what they repay", () => {
    const text = textOf(
      renderHtml(
        <CreditList
          credits={[...LEDGER.credits, { id: "m", day: "2027-01-07", amountPaise: 20000, reason: "movie ticket", repaysId: null }]}
          expenses={{ "zing dinner": { remarks: "zing dinner", day: "2027-01-05" } }}
          repayable={[]}
          today="2027-01-08"
          actions={{ save: reply, remove: reply }}
        />,
      ),
    );
    expect(text).toContain("+₹500RahulWed 6 Jan · Repays “zing dinner” (Tue 5 Jan)");
    expect(text).toContain("+₹200movie ticketThu 7 Jan · Money in");
  });

  test("the allowance and the loan, each with its note and the loan's purpose", () => {
    const text = textOf(
      renderHtml(
        <NoteList
          rows={[
            { id: "a", day: "2027-01-01", amountPaise: 800000, note: "January" },
            { id: "l", day: "2027-01-02", amountPaise: 2000000, note: null, loan: { kind: "borrowed", purpose: "investing" } },
            { id: "r", day: "2027-01-03", amountPaise: 500000, note: null, loan: { kind: "repaid", purpose: null } },
          ]}
          what="Allowance"
          today="2027-01-08"
          actions={{ save: reply, remove: reply }}
        />,
      ),
    );
    expect(text).toContain("+₹8,000AllowanceFri 1 Jan · January");
    expect(text).toContain("+₹20,000Borrowed · for investingSat 2 Jan");
    expect(text).toContain("−₹5,000RepaidSun 3 Jan");
  });
});

describe("the Categories page", () => {
  test("lists each with its use; Delete only for one with no expenses, Merge only with another to merge into", () => {
    const html = renderHtml(
      <CategoryManager
        categories={[
          { id: "cab", name: "Cab" },
          { id: "travel", name: "Travel" },
        ]}
        use={{ cab: 3 }}
        actions={{ rename: reply, merge: reply, remove: reply }}
      />,
    );
    expect(textOf(html)).toContain("Cab3 expensesRenameMerge");
    expect(textOf(html)).toContain("Travel0 expensesRenameMergeDelete");
    expect(html).not.toContain('aria-label="Delete Cab"');
    expect(textOf(renderHtml(<CategoryManager categories={[]} use={{}} actions={{ rename: reply, merge: reply, remove: reply }} />))).toContain("No categories yet");
  });
});

describe("the Undo bar", () => {
  test("shows nothing until a row is deleted", () => {
    expect(renderHtml(<UndoBar />)).toBe("");
  });
});

describe("the family loan", () => {
  const loan = [
    { id: "l1", day: "2027-01-02", kind: "borrowed" as const, amountPaise: 2000000, purpose: "investing" as const, note: null },
    { id: "l2", day: "2027-01-10", kind: "borrowed" as const, amountPaise: 300000, purpose: "other" as const, note: null },
    { id: "l3", day: "2027-01-20", kind: "repaid" as const, amountPaise: 500000, purpose: null, note: null },
  ];

  test("shows what's owed, with borrowed, investing and repaid under it", () => {
    const text = textOf(renderHtml(<OutstandingTile loan={loan} outstanding={1800000} />));
    expect(text).toBe("Outstanding₹18,000Borrowed ₹23,000 (₹20,000 for investing) · repaid ₹5,000");
  });

  test("lists each month's allowance, spent, borrowed and repaid, with every figure labelled", () => {
    const text = textOf(renderHtml(<LoanMonths months={[monthStats({ ...LEDGER, loan }, "2027-01")]} />));
    expect(text).toBe("January 2027Allowance₹8,000Spent₹800Borrowed₹23,000Repaid₹5,000");
  });
});

describe("the download link", () => {
  test("is a plain download of the export route", () => {
    const html = renderHtml(<DownloadLink query="month=2027-01">Download (.xlsx)</DownloadLink>);
    expect(html).toContain('href="/api/money/export?month=2027-01"');
    expect(html).toContain("download");
  });
});
