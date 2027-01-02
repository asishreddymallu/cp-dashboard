import { describe, expect, it } from "vitest";
import { istDayAt } from "@/lib/date";
import { direction, formatRate, formatSigned, priceAsOf, ranAt } from "./format";

describe("formatSigned and formatRate", () => {
  it("always carry the sign", () => {
    expect(formatSigned(120000)).toBe("+₹1,200");
    expect(formatSigned(-30050)).toBe("−₹300.50");
    expect(formatSigned(0)).toBe("₹0");
    expect(formatRate(0.12345)).toBe("+12.35%");
    expect(formatRate(-0.031)).toBe("−3.10%");
    expect(formatRate(0.00001)).toBe("0.00%");
    expect(formatRate(-0.00001)).toBe("0.00%");
  });

  it("name the direction", () => {
    expect([direction(5), direction(-5), direction(0)]).toEqual(["up", "down", "flat"]);
  });
});

describe("priceAsOf and ranAt", () => {
  it("say when a price is from", () => {
    expect(priceAsOf({ day: "2027-01-05", at: istDayAt("2027-01-05", 15, 29) }, "2027-01-05")).toBe("15:29 today");
    expect(priceAsOf({ day: "2027-01-01", at: istDayAt("2027-01-01", 15, 39) }, "2027-01-05")).toBe("15:39, Fri 1 Jan");
    expect(priceAsOf({ day: "2027-01-01", at: null }, "2027-01-05")).toBe("Close, Fri 1 Jan");
  });

  it("say when a run went through", () => {
    expect(ranAt(istDayAt("2027-01-05", 15, 22), "2027-01-05", "2027-01-05")).toBe("at 15:22 today");
    expect(ranAt(istDayAt("2027-01-01", 23, 7), "2027-01-05", "2027-01-01")).toBe("on Fri 1 Jan, 23:07");
  });
});
