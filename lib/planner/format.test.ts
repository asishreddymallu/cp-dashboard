import { describe, expect, test } from "vitest";
import { formatDue } from "./format";

const NOW = Date.parse("2027-01-01T15:00:00+05:30");
const at = (iso: string) => Date.parse(`${iso}+05:30`);

describe("formatDue", () => {
  test.each([
    ["2027-01-01T23:59:00", true, "Today"],
    ["2027-01-01T09:00:00", false, "Today, 09:00"],
    ["2027-01-02T23:59:00", false, "Tomorrow, 23:59"],
    ["2026-12-31T23:59:00", true, "Yesterday"],
    ["2027-01-08T23:59:00", false, "Fri 8 Jan, 23:59"],
    ["2027-01-12T23:59:00", true, "Tue 12 Jan"],
    ["2028-01-03T23:59:00", true, "Mon 3 Jan 2028"],
  ])("writes %s (all day: %s) as %s", (iso, allDay, text) => {
    expect(formatDue(at(iso), allDay, NOW)).toBe(text);
  });
});
