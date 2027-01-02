import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { exportFileName, exportMoney, exportScope, moneySheets, scopeEnd, type ExportDeps } from "./export";
import { EMPTY_PORTFOLIO } from "./invest/model";
import { EMPTY_LEDGER, type Ledger } from "./model";
import { excelSerial, writeXlsx, xmlText } from "./xlsx";

const LEDGER: Ledger = {
  categories: [{ id: "food", name: "Food & Drink" }],
  spends: [
    { id: "zing", day: "2027-01-05", amountPaise: 100000, remarks: "zing dinner", kind: "want", categoryId: "food", categoryBy: "you" },
    { id: "chai", day: "2027-01-05", amountPaise: 1250, remarks: "chai", kind: "need", categoryId: null, categoryBy: null },
    { id: "mess", day: "2027-02-01", amountPaise: 3500000, remarks: "mess bill", kind: "father", categoryId: null, categoryBy: null },
  ],
  credits: [{ id: "c", day: "2027-02-02", amountPaise: 50000, reason: "Rahul", repaysId: "zing" }],
  allowances: [{ id: "a", day: "2027-01-01", amountPaise: 800000, note: null }],
  loan: [
    { id: "l1", day: "2027-01-02", kind: "borrowed", amountPaise: 2000000, purpose: "investing", note: "index fund" },
    { id: "l2", day: "2027-02-10", kind: "repaid", amountPaise: 500000, purpose: null, note: null },
  ],
};

const params = (query: string) => new URLSearchParams(query);

describe("what an export link asks for", () => {
  it.each([
    ["month=2027-01", { kind: "month", month: "2027-01" }],
    ["year=2027", { kind: "year", year: 2027 }],
    ["all=1", { kind: "all" }],
    ["month=2027-03", null],
    ["month=2026-12", null],
    ["month=2027-13", null],
    ["year=2028", null],
    ["year=27", null],
    ["all=yes", null],
    ["", null],
  ])("reads ?%s on 5 Feb 2027", (query, scope) => {
    expect(exportScope(params(query), "2027-02-05")).toEqual(scope);
  });

  it("names the file by what it holds", () => {
    expect(exportFileName({ kind: "month", month: "2027-01" }, "2027-02-05")).toBe("kernel-money-2027-01.xlsx");
    expect(exportFileName({ kind: "year", year: 2027 }, "2027-02-05")).toBe("kernel-money-2027.xlsx");
    expect(exportFileName({ kind: "all" }, "2027-02-05")).toBe("kernel-money-all-2027-02-05.xlsx");
  });
});

describe("the sheets", () => {
  it("are Spending, Credits, Allowance and Family loan, Spending in the old columns' order", () => {
    const sheets = moneySheets(LEDGER, { kind: "all" });
    expect(sheets.map((sheet) => sheet.name)).toEqual(["Spending", "Credits", "Allowance", "Family loan"]);
    expect(sheets[0]?.columns.map((column) => column.header)).toEqual(["Date", "Category", "Need/Want/Father", "Remarks", "Amount"]);
  });

  it("put a month's rows by their own day, with real dates and exact amounts", () => {
    const [spending, credits, allowance] = moneySheets(LEDGER, { kind: "month", month: "2027-01" });
    expect(spending?.rows).toEqual([
      [{ kind: "date", day: "2027-01-05" }, { kind: "text", value: "Food & Drink" }, { kind: "text", value: "Want" }, { kind: "text", value: "zing dinner" }, { kind: "money", decimal: "1000" }],
      [{ kind: "date", day: "2027-01-05" }, { kind: "blank" }, { kind: "text", value: "Need" }, { kind: "text", value: "chai" }, { kind: "money", decimal: "12.5" }],
    ]);
    expect(credits?.rows).toEqual([]);
    expect(allowance?.rows).toEqual([[{ kind: "date", day: "2027-01-01" }, { kind: "money", decimal: "8000" }, { kind: "blank" }]]);
  });

  it("name the expense a credit repays", () => {
    const credits = moneySheets(LEDGER, { kind: "month", month: "2027-02" })[1];
    expect(credits?.rows[0]?.[3]).toEqual({ kind: "text", value: "zing dinner (Tue 5 Jan 2027)" });
  });

  it("carry the family loan's outstanding forward into a later month, and run it on", () => {
    const loan = moneySheets(LEDGER, { kind: "month", month: "2027-02" })[3];
    expect(loan?.rows).toEqual([
      [{ kind: "blank" }, { kind: "blank" }, { kind: "blank" }, { kind: "blank" }, { kind: "text", value: "Brought forward" }, { kind: "money", decimal: "20000" }],
      [{ kind: "date", day: "2027-02-10" }, { kind: "blank" }, { kind: "money", decimal: "5000" }, { kind: "blank" }, { kind: "blank" }, { kind: "money", decimal: "15000" }],
    ]);
    const all = moneySheets(LEDGER, { kind: "all" })[3];
    expect(all?.rows[0]?.[3]).toEqual({ kind: "text", value: "Investing" });
    expect(all?.rows).toHaveLength(2);
  });

  it("are empty but for headers with nothing logged", () => {
    expect(moneySheets(EMPTY_LEDGER, { kind: "year", year: 2027 }).every((sheet) => sheet.rows.length === 0)).toBe(true);
  });
});

describe("the .xlsx file", () => {
  const files = unzipSync(writeXlsx(moneySheets(LEDGER, { kind: "all" })));
  const xml = (path: string) => strFromU8(files[path] ?? new Uint8Array());

  it("holds the parts Excel and Google Sheets need", () => {
    expect(Object.keys(files)).toEqual([
      "[Content_Types].xml",
      "_rels/.rels",
      "xl/workbook.xml",
      "xl/_rels/workbook.xml.rels",
      "xl/styles.xml",
      "xl/worksheets/sheet1.xml",
      "xl/worksheets/sheet2.xml",
      "xl/worksheets/sheet3.xml",
      "xl/worksheets/sheet4.xml",
      "xl/sharedStrings.xml",
    ]);
    expect(xml("xl/workbook.xml")).toContain('<sheet name="Family loan" sheetId="4" r:id="rId4"/>');
    expect(xml("[Content_Types].xml")).toContain('PartName="/xl/worksheets/sheet4.xml"');
  });

  it("writes dates as serial days with a date format, and amounts as numbers with a ₹ format", () => {
    const sheet = xml("xl/worksheets/sheet1.xml");
    expect(sheet).toContain(`<c r="A2" s="1"><v>${excelSerial("2027-01-05")}</v></c>`);
    expect(sheet).toContain('<c r="E3" s="2"><v>12.5</v></c>');
    expect(xml("xl/styles.xml")).toContain('formatCode="d mmm yyyy"');
    expect(xml("xl/styles.xml")).toContain('formatCode="&quot;₹&quot;#,##0.00"');
  });

  it("freezes a bold header row", () => {
    const sheet = xml("xl/worksheets/sheet1.xml");
    expect(sheet).toContain('<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>');
    expect(sheet).toMatch(/<row r="1"><c r="A1" t="s" s="3">/);
  });

  it("keeps each text once in the shared strings, escaped", () => {
    const strings = xml("xl/sharedStrings.xml");
    expect(strings).toContain("Food &amp; Drink");
    // Four sheets head a column "Date"; the text is stored once.
    expect(strings.match(/>Date</g)).toHaveLength(1);
  });
});

describe("the writer's pieces", () => {
  it("counts days as Excel does", () => {
    expect(excelSerial("1900-03-01")).toBe(61);
    expect(excelSerial("2027-01-01")).toBe(46388);
  });

  it("escapes XML and drops characters XML can't hold", () => {
    expect(xmlText(`a<b>&"c"\u0001`)).toBe("a&lt;b&gt;&amp;&quot;c&quot;");
  });
});

describe("the download's reply", () => {
  const deps = (changes: Partial<ExportDeps> = {}): ExportDeps => ({
    isOwner: async () => true,
    readLedger: async () => ({ ok: true, data: LEDGER }),
    readPortfolio: async () => ({ ok: true, data: EMPTY_PORTFOLIO }),
    // 18:00 on 5 Feb 2027 in India.
    now: () => Date.parse("2027-02-05T12:30:00Z"),
    ...changes,
  });

  it("is the month's workbook, as an attachment, never cached", async () => {
    const reply = await exportMoney(params("month=2027-01"), deps());
    expect(reply.status).toBe(200);
    expect(reply.headers.get("content-type")).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(reply.headers.get("content-disposition")).toBe('attachment; filename="kernel-money-2027-01.xlsx"');
    expect(reply.headers.get("cache-control")).toBe("private, no-store");
    const files = unzipSync(new Uint8Array(await reply.arrayBuffer()));
    expect(strFromU8(files["xl/sharedStrings.xml"] ?? new Uint8Array())).toContain("zing dinner");
    expect(strFromU8(files["xl/workbook.xml"] ?? new Uint8Array())).toContain('<sheet name="Investments" sheetId="5" r:id="rId5"/>');
  });

  it("refuses anyone but the owner before reading anything", async () => {
    let read = false;
    const reply = await exportMoney(params("all=1"), deps({ isOwner: async () => false, readLedger: async () => ((read = true), { ok: true, data: LEDGER }) }));
    expect(reply.status).toBe(401);
    expect(read).toBe(false);
  });

  it("says what it takes when the link names nothing it can read", async () => {
    expect((await exportMoney(params("month=2027-03"), deps())).status).toBe(400);
  });

  it("says when the ledger can't be read", async () => {
    const reply = await exportMoney(params("all=1"), deps({ readLedger: async () => ({ ok: false, error: "offline" }) }));
    expect(reply.status).toBe(502);
    expect(await reply.text()).toBe("Couldn't read your money: offline");
  });

  it("says when the investments can't be read", async () => {
    const reply = await exportMoney(params("all=1"), deps({ readPortfolio: async () => ({ ok: false, error: "offline" }) }));
    expect(reply.status).toBe(502);
    expect(await reply.text()).toBe("Couldn't read your investments: offline");
  });
});

describe("scopeEnd", () => {
  it("is the period's last day, no later than today", () => {
    expect(scopeEnd({ kind: "month", month: "2027-01" }, "2027-02-05")).toBe("2027-01-31");
    expect(scopeEnd({ kind: "month", month: "2028-02" }, "2028-12-05")).toBe("2028-02-29");
    expect(scopeEnd({ kind: "month", month: "2027-12" }, "2028-01-05")).toBe("2027-12-31");
    expect(scopeEnd({ kind: "month", month: "2027-02" }, "2027-02-05")).toBe("2027-02-05");
    expect(scopeEnd({ kind: "year", year: 2027 }, "2027-02-05")).toBe("2027-02-05");
    expect(scopeEnd({ kind: "year", year: 2027 }, "2028-02-05")).toBe("2027-12-31");
    expect(scopeEnd({ kind: "all" }, "2027-02-05")).toBe("2027-02-05");
  });
});
