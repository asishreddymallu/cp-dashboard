import { strToU8, zipSync } from "fflate";

/*
 * A small .xlsx writer (Office Open XML, the parts every reader needs and
 * no more), so a download opens cleanly in Excel and Google Sheets:
 *  - text as shared strings, the most widely read form;
 *  - dates as real dates (serial days from 1899-12-30, as Excel counts),
 *    formatted "1 Jan 2027";
 *  - amounts as real numbers written from exact decimal text, formatted
 *    "₹#,##0.00"; whole counts as "#,##0", and rates as "0.00%";
 *  - a bold header row, frozen, and set column widths.
 * fflate only zips.
 */

export type Cell =
  | { kind: "text"; value: string }
  | { kind: "date"; day: string }
  | { kind: "money"; decimal: string }
  | { kind: "count"; value: number }
  | { kind: "percent"; rate: number }
  | { kind: "blank" };

export interface Sheet {
  /** At most 31 characters, none of : \ / ? * [ ]. */
  name: string;
  columns: { header: string; width: number }[];
  rows: Cell[][];
}

export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export const text = (value: string): Cell => ({ kind: "text", value });
export const date = (day: string): Cell => ({ kind: "date", day });
export const money = (decimal: string): Cell => ({ kind: "money", decimal });
/** A whole number, like a count of shares. */
export const count = (value: number): Cell => ({ kind: "count", value });
/** A rate, 0.1234 shown as 12.34%. */
export const percent = (rate: number): Cell => ({ kind: "percent", rate });
export const blank: Cell = { kind: "blank" };

/** Style indexes in styles.xml's cellXfs. */
const STYLE = { plain: 0, date: 1, money: 2, header: 3, count: 4, percent: 5 } as const;
const EXCEL_EPOCH = Date.UTC(1899, 11, 30);
const DAY_MS = 86_400_000;

/** The day "2027-01-05" as Excel's serial number: 46392. */
export function excelSerial(day: string): number {
  return Math.round((Date.parse(`${day}T00:00:00Z`) - EXCEL_EPOCH) / DAY_MS);
}

/** Text fit for XML: escaped, with the control characters XML 1.0 forbids taken out. */
export function xmlText(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** Column 0 as "A", 26 as "AA". */
function columnName(index: number): string {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

class SharedStrings {
  private readonly index = new Map<string, number>();
  private readonly list: string[] = [];
  private count = 0;

  of(value: string): number {
    this.count += 1;
    const known = this.index.get(value);
    if (known !== undefined) return known;
    this.index.set(value, this.list.length);
    this.list.push(value);
    return this.list.length - 1;
  }

  xml(): string {
    const items = this.list.map((value) => `<si><t xml:space="preserve">${xmlText(value)}</t></si>`).join("");
    return `${XML}<sst xmlns="${MAIN}" count="${this.count}" uniqueCount="${this.list.length}">${items}</sst>`;
  }
}

function cellXml(cell: Cell, ref: string, strings: SharedStrings, header: boolean): string {
  switch (cell.kind) {
    case "text":
      return `<c r="${ref}" t="s"${header ? ` s="${STYLE.header}"` : ""}><v>${strings.of(cell.value)}</v></c>`;
    case "date":
      return `<c r="${ref}" s="${STYLE.date}"><v>${excelSerial(cell.day)}</v></c>`;
    case "money":
      return `<c r="${ref}" s="${STYLE.money}"><v>${cell.decimal}</v></c>`;
    case "count":
      return `<c r="${ref}" s="${STYLE.count}"><v>${Math.trunc(cell.value)}</v></c>`;
    case "percent":
      return Number.isFinite(cell.rate) ? `<c r="${ref}" s="${STYLE.percent}"><v>${cell.rate.toFixed(6)}</v></c>` : "";
    case "blank":
      return "";
  }
}

function sheetXml(sheet: Sheet, strings: SharedStrings): string {
  const header = sheet.columns.map((column) => text(column.header));
  const rows = [header, ...sheet.rows].map((cells, row) => {
    const xml = cells.map((cell, column) => cellXml(cell, `${columnName(column)}${row + 1}`, strings, row === 0)).join("");
    return `<row r="${row + 1}">${xml}</row>`;
  });
  const cols = sheet.columns.map((column, index) => `<col min="${index + 1}" max="${index + 1}" width="${column.width}" customWidth="1"/>`).join("");
  const last = `${columnName(Math.max(0, sheet.columns.length - 1))}${sheet.rows.length + 1}`;
  return (
    `${XML}<worksheet xmlns="${MAIN}" xmlns:r="${REL}">` +
    `<dimension ref="A1:${last}"/>` +
    `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="15"/><cols>${cols}</cols><sheetData>${rows.join("")}</sheetData></worksheet>`
  );
}

const STYLES =
  `${XML}<styleSheet xmlns="${MAIN}">` +
  `<numFmts count="2"><numFmt numFmtId="164" formatCode="d mmm yyyy"/><numFmt numFmtId="165" formatCode="&quot;₹&quot;#,##0.00"/></numFmts>` +
  `<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>` +
  `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
  `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
  `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
  `<cellXfs count="6">` +
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
  `<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
  `<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
  `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>` +
  `<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
  `<xf numFmtId="10" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
  `</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

/** The workbook's bytes: each sheet in order, the first one open. */
export function writeXlsx(sheets: readonly Sheet[]): Uint8Array {
  const strings = new SharedStrings();
  const worksheets = sheets.map((sheet) => sheetXml(sheet, strings));
  const sheetTypes = sheets
    .map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
    .join("");
  const files: Record<string, string> = {
    "[Content_Types].xml":
      `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      sheetTypes +
      `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
      `<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>` +
      `</Types>`,
    "_rels/.rels":
      `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml":
      `${XML}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>` +
      sheets.map((sheet, index) => `<sheet name="${xmlText(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("") +
      `</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels":
      `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join("") +
      `<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/>` +
      `<Relationship Id="rId${sheets.length + 2}" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/>` +
      `</Relationships>`,
    "xl/styles.xml": STYLES,
  };
  worksheets.forEach((xml, index) => {
    files[`xl/worksheets/sheet${index + 1}.xml`] = xml;
  });
  // Written after the sheets, so it holds every string they used.
  files["xl/sharedStrings.xml"] = strings.xml();
  return zipSync(Object.fromEntries(Object.entries(files).map(([path, xml]) => [path, strToU8(xml)])), { level: 6 });
}
