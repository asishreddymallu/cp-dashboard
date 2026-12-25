import { describe, expect, test } from "vitest";
import { isActivePath } from "./nav";

describe("isActivePath", () => {
  test("is active on the item's own page", () => {
    expect(isActivePath("/today", "/today")).toBe(true);
  });

  test("stays active on the item's sub-pages", () => {
    expect(isActivePath("/problems/2305D", "/problems")).toBe(true);
  });

  test("ignores a page that only shares a prefix", () => {
    expect(isActivePath("/problemsets", "/problems")).toBe(false);
  });

  test("is inactive everywhere else", () => {
    expect(isActivePath("/contests", "/today")).toBe(false);
    expect(isActivePath("/", "/today")).toBe(false);
  });
});
