import { describe, expect, it } from "vitest";
import type { CategoryBy } from "./model";
import { buildTagger, normaliseRemarks, type TaggedRemark } from "./tagger";

const row = (remarks: string, categoryId: string, categoryBy: CategoryBy = "you", day = "2027-01-05"): TaggedRemark => ({
  remarks,
  categoryId,
  categoryBy,
  day,
});

describe("normalising remarks", () => {
  it("ignores case, punctuation and spacing", () => {
    expect(normaliseRemarks("  Ice-Cream,  HALL! ")).toBe("ice cream hall");
  });
});

describe("guessing a category from your history", () => {
  it("has no guess with no history", () => {
    expect(buildTagger([])("canteen")).toBeNull();
  });

  it("gives remarks you've used before their category, in any case", () => {
    expect(buildTagger([row("canteen", "canteen-id")])("Canteen")).toBe("canteen-id");
  });

  it("lets your own choice outweigh kept guesses: a correction teaches it", () => {
    const history = [row("zing", "food", "guess", "2027-01-02"), row("zing", "food", "guess", "2027-01-03"), row("zing", "dinner", "you", "2027-01-04")];
    expect(buildTagger(history)("zing")).toBe("dinner");
  });

  it("breaks a tie by the newest", () => {
    const history = [row("uber", "cab", "you", "2027-01-02"), row("uber", "travel", "you", "2027-01-09")];
    expect(buildTagger(history)("uber")).toBe("travel");
  });

  it("votes by words for remarks it hasn't seen whole", () => {
    const tag = buildTagger([row("ice cream hall", "snacks"), row("cream roll", "snacks"), row("hall mess", "mess")]);
    expect(tag("ice cream")).toBe("snacks");
  });

  it("makes no guess when the words split evenly", () => {
    expect(buildTagger([row("cab airport", "cab"), row("flight airport", "flight")])("airport")).toBeNull();
  });

  it("makes no guess from stop words and bare numbers alone", () => {
    expect(buildTagger([row("for the 2 of us", "food")])("for 2")).toBeNull();
  });

  it("keeps similar categories apart: Cab's words don't guess Travel", () => {
    const tag = buildTagger([row("auto to station", "cab"), row("train ticket", "travel")]);
    expect(tag("auto")).toBe("cab");
    expect(tag("train")).toBe("travel");
  });

  it("skips empty remarks in the history", () => {
    expect(buildTagger([row("!!!", "food")])("!!!")).toBeNull();
  });
});
