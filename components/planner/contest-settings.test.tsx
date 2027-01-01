import { describe, expect, test, vi } from "vitest";
import { plannerRound } from "@/test/fixtures/planner-contest";
import { renderHtml, textOf } from "@/test/render";
import { ContestSettingsCard } from "./contest-settings";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const NOW = Date.parse("2027-01-06T12:00:00+05:30");
const reply = async () => ({ ok: true as const, id: "x" });
const TYPES = [
  { roundType: "div1", included: false },
  { roundType: "div2", included: true },
] as const;

const render = (contests = [plannerRound("1001", "2027-01-09T20:05:00")]) =>
  renderHtml(<ContestSettingsCard load={{ ok: true, contests, types: [...TYPES] }} now={NOW} setType={reply} decide={reply} />);

describe("ContestSettingsCard", () => {
  test("shows each type as a pressed or unpressed button, named in words", () => {
    const html = render();

    expect(html).toMatch(/<button[^>]*aria-pressed="false"[^>]*>Div\. 1<\/button>/);
    expect(html).toMatch(/<button[^>]*aria-pressed="true"[^>]*><svg[\s\S]*?<\/svg>Div\. 2<\/button>/);
  });

  test("lists each upcoming round with when it runs, why it's in or out, and its one choice", () => {
    const html = render([
      plannerRound("1001", "2027-01-09T20:05:00"),
      plannerRound("1002", "2027-01-10T20:05:00", { name: "Codeforces Round 1002 (Div. 1)", roundType: "div1", inPlanner: false, reason: "Div. 1 rounds aren't in by default" }),
      plannerRound("1003", "2027-01-11T20:05:00", { decision: "skip", inPlanner: false, reason: "Skipped by you" }),
    ]);
    const text = textOf(html);

    expect(text).toContain("Codeforces Round 1001 (Div. 2)Sat 9 Jan, 20:05–22:05In the Planner: Div. 2 rounds are in by defaultSkip");
    expect(text).toContain("Not in the Planner: Div. 1 rounds aren't in by defaultInclude");
    expect(text).toContain("Not in the Planner: Skipped by youLet its type decide");
    expect(html).toContain('aria-label="Include: Codeforces Round 1002 (Div. 1)"');
  });

  test("says when there are no rounds yet, and why the load failed when it did", () => {
    expect(textOf(render([]))).toContain("No upcoming rounds yet: the Codeforces sync brings them in every hour.");
    expect(
      textOf(renderHtml(<ContestSettingsCard load={{ ok: false, error: "timeout" }} now={NOW} setType={reply} decide={reply} />)),
    ).toContain("Couldn't read the contests: timeout");
  });
});
