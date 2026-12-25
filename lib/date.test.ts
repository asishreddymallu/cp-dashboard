import { describe, expect, test } from "vitest";
import { formatDayLabel } from "./date";

describe("formatDayLabel", () => {
  test("names the weekday, day and month, like the Today mockup", () => {
    expect(formatDayLabel(new Date("2026-12-24T09:00:00Z"))).toBe("Thursday, 24 December");
  });

  test("follows India time, not the server's: 23:59:59 IST is still the 24th", () => {
    expect(formatDayLabel(new Date("2026-12-24T18:29:59Z"))).toBe("Thursday, 24 December");
  });

  test("and at midnight IST it is already the 25th", () => {
    expect(formatDayLabel(new Date("2026-12-24T18:30:00Z"))).toBe("Friday, 25 December");
  });
});
