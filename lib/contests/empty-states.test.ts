import { describe, expect, it } from "vitest";
import { problemsEmptyText, standingsEmptyText } from "./empty-states";

describe("problemsEmptyText", () => {
  it("says the problems show at the start before it, and is never wrong about a round that has begun", () => {
    expect(problemsEmptyText("upcoming", false)).toBe("The problems show once the round starts and Codeforces lists them.");
    expect(problemsEmptyText("running", true)).toBe("Reading the round's problems from Codeforces…");
    expect(problemsEmptyText("over", true)).toBe("Reading the round's problems from Codeforces…");
  });

  it("says what happens next once the read has been tried", () => {
    expect(problemsEmptyText("running", false)).toBe(
      "The problems show once Codeforces' standings have been read, within a few minutes.",
    );
    expect(problemsEmptyText("over", false)).toBe("The round's problems appear after the next sync.");
  });
});

describe("standingsEmptyText", () => {
  it("explains a round you aren't in, whatever its state", () => {
    for (const state of ["upcoming", "running", "over"] as const) {
      expect(standingsEmptyText(false, state, false)).toBe(
        "The standings show for rounds you take part in: register on Codeforces, submit to it, or open this view while it runs.",
      );
    }
  });

  it("waits for the start only before it", () => {
    expect(standingsEmptyText(true, "upcoming", false)).toBe("The standings show once the round starts.");
    expect(standingsEmptyText(true, "running", false)).not.toContain("once the round starts");
    expect(standingsEmptyText(true, "over", false)).not.toContain("once the round starts");
  });

  it("says they're being read while a read is under way", () => {
    expect(standingsEmptyText(true, "running", true)).toBe("Reading the standings from Codeforces…");
    expect(standingsEmptyText(true, "over", true)).toBe("Reading the standings from Codeforces…");
  });

  it("points a finished round at the next sync once the read has been tried, as for a round the view found final standings for", () => {
    expect(standingsEmptyText(true, "over", false)).toBe("Final standings appear after the next sync.");
    expect(standingsEmptyText(true, "running", false)).toBe(
      "The standings show once they have been read, within a few minutes.",
    );
  });
});
