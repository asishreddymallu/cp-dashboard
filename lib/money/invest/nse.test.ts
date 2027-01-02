import { describe, expect, it } from "vitest";
import { bhavcopyUrl, csvRows, mergeSymbolLists, parseBhavcopy, parseEquityList, parseEtfList, pricePaise } from "./nse";

// Real rows from NSE's files of 1 Jan 2027 and 5 Jul 2024, trimmed.
const UDIFF = `TradDt,BizDt,Sgmt,Src,FinInstrmTp,FinInstrmId,ISIN,TckrSymb,SctySrs,XpryDt,FininstrmActlXpryDt,StrkPric,OptnTp,FinInstrmNm,OpnPric,HghPric,LwPric,ClsPric,LastPric,PrvsClsgPric,UndrlygPric,SttlmPric,OpnIntrst,ChngInOpnIntrst,TtlTradgVol,TtlTrfVal,TtlNbOfTxsExctd,SsnId,NewBrdLotQty,Rmks,Rsvd1,Rsvd2,Rsvd3,Rsvd4
2027-01-01,2027-01-01,CM,NSE,STK,19078,IN0020200104,SGBJUN28,GB,,,,,2.5%GOLDBONDS2028SR-III,12300.02,12379.99,12300.00,12309.86,12303.01,12295.46,,12309.86,,,243,2998034.76,53,F1,1,,,,,
2027-01-01,2027-01-01,CM,NSE,STK,10576,INF204KB14I2,NIFTYBEES,EQ,,,,,NIP IND ETF NIFTY BEES,288.06,289.44,286.45,289.26,289.38,288.06,,289.26,,,7571495,2186145467.97,44344,F1,1,,,,,
2027-01-01,2027-01-01,CM,NSE,STK,2885,INE002A01018,RELIANCE,EQ,,,,,RELIANCE INDUSTRIES LTD,1225.00,1230.70,1217.10,1230.70,1230.70,1231.00,,1230.68,,,6177121,7560942918.20,83533,F1,1,,,,,
2027-01-01,2027-01-01,CM,NSE,STK,759294,INE304W01038,BLUESTONE,BL,,,,,BLUESTONE JEWEL LFSTL LTD,760.00,760.00,760.00,760.00,760.00,517.00,,760.00,,,6080438,4621132880.00,11,F1,999999999,,,,,
2027-01-01,2027-01-01,CM,NSE,STK,759291,INE304W01038,BLUESTONE,EQ,,,,,BLUESTONE JEWEL LFSTL LTD,780.10,809.90,780.10,794.05,790.55,779.25,,794.26,,,397451,317743568.40,21470,F1,1,,,,,
2027-01-01,2027-01-01,CM,NSE,IDF,1,,NIFTY,,,,,,NIFTY 50,1.00,1.00,1.00,1.00,1.00,1.00,,1.00,,,1,1.00,1,F1,1,,,,,
`;
const LEGACY = `SYMBOL,SERIES,OPEN,HIGH,LOW,CLOSE,LAST,PREVCLOSE,TOTTRDQTY,TOTTRDVAL,TIMESTAMP,TOTALTRADES,ISIN,
NIFTYBEES,EQ,271.99,271.99,269.31,270.53,270.97,270.53,3971873,1073013173.87,05-JUL-2024,50731,INF204KB14I2,
RELIANCE,EQ,3107.65,3197,3096,3177.25,3189.9,3108.05,6134855,19323716027.9,05-JUL-2024,261494,INE002A01018,
`;
const EQUITIES = `SYMBOL,NAME OF COMPANY, SERIES, DATE OF LISTING, PAID UP VALUE, MARKET LOT, ISIN NUMBER, FACE VALUE
20MICRONS,20 Microns Limited,EQ,06-OCT-2008,5,1,INE144J01027,5
BAJAJ-AUTO,Bajaj Auto Limited,EQ,26-MAY-2008,10,1,INE917I01010,10
M&M,Mahindra & Mahindra Limited,EQ,03-JAN-1996,5,1,INE101A01026,5
bad symbol,Someone,EQ,03-JAN-1996,5,1,XX,5
`;
const ETFS = `Symbol,Underlying Asset,SecurityName,DateofListing,MarketLot,ISINNumber,FaceValue,ETF Underlying,Underlying Key
NIFTYBEES,Nifty 50,NIPINDETFNIFTYBEES,08-Jan-02,1,INF204KB14I2,1,EQUITY,Nifty 50
JUNIORBEES,Nippon India ETF Nifty Next 50 Junior BeES,NIP IND ETF JUNIOR BEES,06-Mar-03,1,INF732E01045,1.25,EQUITY,Nifty Next 50
GOLDBEES,Gold,NIPINDETFGOLDBEES,19-Mar-07,1,INF204KB17I5,1,COMMODITY,GOLD
`;

describe("bhavcopyUrl", () => {
  it("uses the UDiFF file from 8 July 2024", () => {
    expect(bhavcopyUrl("2027-01-01")).toEqual({
      url: "https://nsearchives.nseindia.com/content/cm/BhavCopy_NSE_CM_0_0_0_20270101_F_0000.csv.zip",
      format: "udiff",
    });
    expect(bhavcopyUrl("2024-07-08").format).toBe("udiff");
  });

  it("uses the older file before it", () => {
    expect(bhavcopyUrl("2024-07-05")).toEqual({
      url: "https://nsearchives.nseindia.com/content/historical/EQUITIES/2024/JUL/cm05JUL2024bhav.csv.zip",
      format: "legacy",
    });
    expect(bhavcopyUrl("2023-03-01").url).toMatch(/\/2023\/MAR\/cm01MAR2023bhav\.csv\.zip$/);
  });
});

describe("pricePaise", () => {
  it.each([
    ["1230.70", 123070],
    ["1230.7", 123070],
    ["3197", 319700],
    ["289.260009765625", 28926],
    ["101.66999816894531", 10167],
    ["0.05", 5],
    ["12.345", 1235],
  ])("reads %s as %i paise", (text, paise) => {
    expect(pricePaise(text)).toBe(paise);
  });

  it.each(["", "-5", "0", "0.00", "1e3", "12,300", "abc"])("refuses %j", (text) => {
    expect(pricePaise(text)).toBeNull();
  });
});

describe("csvRows", () => {
  it("trims cells, skips blank lines, and reads a quoted comma as part of the cell", () => {
    expect(csvRows('a, b ,c\r\n\r\n"x, y","say ""hi""",z\n')).toEqual([
      ["a", "b", "c"],
      ["x, y", 'say "hi"', "z"],
    ]);
  });
});

describe("parseBhavcopy", () => {
  it("reads each share's close from the UDiFF file, leaving out indices", () => {
    const closes = parseBhavcopy(UDIFF, "udiff");
    expect(closes.get("RELIANCE")).toBe(123070);
    expect(closes.get("NIFTYBEES")).toBe(28926);
    expect(closes.has("NIFTY")).toBe(false);
  });

  it("takes the normal series when a symbol trades in several", () => {
    expect(parseBhavcopy(UDIFF, "udiff").get("BLUESTONE")).toBe(79405);
  });

  it("reads the older format, and only the wanted symbols when asked", () => {
    expect(Object.fromEntries(parseBhavcopy(LEGACY, "legacy"))).toEqual({ NIFTYBEES: 27053, RELIANCE: 317725 });
    expect([...parseBhavcopy(UDIFF, "udiff", new Set(["RELIANCE"])).keys()]).toEqual(["RELIANCE"]);
  });

  it("finds nothing in a file that isn't one", () => {
    expect(parseBhavcopy("<html>blocked</html>", "udiff").size).toBe(0);
  });
});

describe("the symbol lists", () => {
  it("reads the stock list's symbols, names, series and ISINs, leaving out rows it can't use", () => {
    expect(parseEquityList(EQUITIES)).toEqual([
      { symbol: "20MICRONS", name: "20 Microns Limited", kind: "equity", series: "EQ", isin: "INE144J01027", listed: true },
      { symbol: "BAJAJ-AUTO", name: "Bajaj Auto Limited", kind: "equity", series: "EQ", isin: "INE917I01010", listed: true },
      { symbol: "M&M", name: "Mahindra & Mahindra Limited", kind: "equity", series: "EQ", isin: "INE101A01026", listed: true },
    ]);
  });

  it("names ETFs by what they track", () => {
    expect(parseEtfList(ETFS).map((etf) => [etf.symbol, etf.name, etf.kind, etf.series])).toEqual([
      ["NIFTYBEES", "Nifty 50 ETF", "etf", null],
      ["JUNIORBEES", "Nippon India ETF Nifty Next 50 Junior BeES", "etf", null],
      ["GOLDBEES", "Gold ETF", "etf", null],
    ]);
  });

  it("merges both lists by symbol, in order", () => {
    const merged = mergeSymbolLists(parseEquityList(EQUITIES), parseEtfList(ETFS));
    expect(merged.map((each) => each.symbol)).toEqual(["20MICRONS", "BAJAJ-AUTO", "GOLDBEES", "JUNIORBEES", "M&M", "NIFTYBEES"]);
  });
});
