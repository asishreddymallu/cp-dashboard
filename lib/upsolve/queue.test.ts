import { describe, expect, it } from "vitest";
import { UPSOLVE_WINDOW_DAYS, wasInUpsolveQueue, type Attempt } from "./queue";

const DAY_MS = 86_400_000;
const ACCEPTED_AT = "2026-12-28T15:44:00.000Z";
const daysBefore = (days: number) => new Date(Date.parse(ACCEPTED_AT) - days * DAY_MS).toISOString();
const attempt = (verdict: string, days: number): Attempt => ({ verdict, submittedAt: daysBefore(days) });

/*
 * The same rule as the cp_upsolve_queue view (supabase/migrations), asked
 * just before an Accepted: was the problem on the queue then?
 */
describe("wasInUpsolveQueue", () => {
  it("is true after a wrong attempt in the window", () => {
    expect(wasInUpsolveQueue([attempt("WRONG_ANSWER", 1)], null, ACCEPTED_AT)).toBe(true);
  });

  it("is false for a first try that's Accepted", () => {
    expect(wasInUpsolveQueue([], null, ACCEPTED_AT)).toBe(false);
  });

  it("ignores attempts made after the Accepted", () => {
    expect(wasInUpsolveQueue([attempt("WRONG_ANSWER", -1)], null, ACCEPTED_AT)).toBe(false);
  });

  it("is false when the problem was solved before", () => {
    expect(wasInUpsolveQueue([attempt("WRONG_ANSWER", 3), attempt("OK", 2)], null, ACCEPTED_AT)).toBe(false);
  });

  it("doesn't count attempts in a round that hasn't finished: the queue holds them until it does", () => {
    const held = { ...attempt("WRONG_ANSWER", 0.01), held: true };
    expect(wasInUpsolveQueue([held], null, ACCEPTED_AT)).toBe(false);
    expect(wasInUpsolveQueue([held, attempt("WRONG_ANSWER", 3)], null, ACCEPTED_AT)).toBe(true);
  });

  it("doesn't count compile errors, skipped or still-testing submissions", () => {
    const attempts = ["COMPILATION_ERROR", "SKIPPED", "TESTING"].map((verdict) => attempt(verdict, 1));
    expect(wasInUpsolveQueue(attempts, null, ACCEPTED_AT)).toBe(false);
  });

  it(`is false once the last wrong attempt is over ${UPSOLVE_WINDOW_DAYS} days old`, () => {
    expect(wasInUpsolveQueue([attempt("WRONG_ANSWER", 61)], null, ACCEPTED_AT)).toBe(false);
    expect(wasInUpsolveQueue([attempt("WRONG_ANSWER", 59)], null, ACCEPTED_AT)).toBe(true);
  });

  it("is false when dismissed after the last wrong attempt, true when tried again since", () => {
    expect(wasInUpsolveQueue([attempt("WRONG_ANSWER", 3)], daysBefore(2), ACCEPTED_AT)).toBe(false);
    expect(
      wasInUpsolveQueue([attempt("WRONG_ANSWER", 3), attempt("WRONG_ANSWER", 1)], daysBefore(2), ACCEPTED_AT),
    ).toBe(true);
  });
});
