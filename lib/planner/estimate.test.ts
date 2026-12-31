import { describe, expect, test } from "vitest";
import { findEstimate, formatEstimate } from "./estimate";

describe("findEstimate", () => {
  test.each([
    ["finish portfolio hero 2h", 120, "2h"],
    ["read 1.5h", 90, "1.5h"],
    ["revise 1h30m", 90, "1h30m"],
    ["revise 1h 30m", 90, "1h 30m"],
    ["revise 1h30", 90, "1h30"],
    ["call 45 min", 45, "45 min"],
    ["stretch 10m", 10, "10m"],
    ["essay 3 hours", 180, "3 hours"],
  ])("finds the estimate in %s", (text, minutes, found) => {
    const estimate = findEstimate(text);
    expect(estimate?.minutes).toBe(minutes);
    expect(estimate && text.slice(estimate.index, estimate.index + estimate.length)).toBe(found);
  });

  test.each([
    ["DS assignment 3 fri 11:59pm"],
    ["CA quiz 2 next tue 9am"],
    ["submit 2 hw"],
    ["0h"],
    ["200h"],
  ])("finds none in %s", (text) => {
    expect(findEstimate(text)).toBeNull();
  });
});

describe("formatEstimate", () => {
  test.each([
    [45, "45 min"],
    [60, "1 h"],
    [90, "1 h 30 min"],
    [120, "2 h"],
  ])("writes %i minutes as %s", (minutes, text) => {
    expect(formatEstimate(minutes)).toBe(text);
  });
});
