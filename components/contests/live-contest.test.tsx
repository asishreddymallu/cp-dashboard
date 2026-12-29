import { describe, expect, test, vi } from "vitest";
import type { LiveProblem, LiveView, StandingsTable } from "@/lib/contests/live-protocol";
import { renderHtml, spokenTextOf, textOf, visibleTextOf } from "@/test/render";
import { LiveContest, LivePanel } from "./live-contest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

// 21:00 IST on Tue 5 Jan 2027, 55 minutes into Hello 2027.
const NOW = Date.parse("2027-01-05T15:30:00.000Z");
const START = NOW - 55 * 60_000;

function problem(index: string, overrides: Partial<LiveProblem> = {}): LiveProblem {
  return {
    problemId: `2306${index}`,
    index,
    name: `Problem ${index} name`,
    points: 500,
    status: "none",
    wrongAttempts: 0,
    failedTest1: 0,
    ...overrides,
  };
}

const STANDINGS: StandingsTable = {
  problems: ["A", "B"],
  lines: [
    {
      handles: ["Asish_Uchiha"],
      rank: 812,
      points: 496,
      penalty: 0,
      yours: true,
      rating: 1650,
      cells: [
        { points: 496, rejected: 0, preliminary: true, time: 240 },
        { points: 0, rejected: 0, preliminary: false, time: null },
      ],
    },
  ],
  fetchedAt: new Date(NOW - 60_000).toISOString(),
  final: false,
  settled: false,
  error: null,
  friendsFrom: "env",
};

function view(overrides: Partial<LiveView> = {}): LiveView {
  return {
    contestId: "2306",
    name: "Hello 2027",
    kind: "CF",
    startAt: START,
    durationS: 9000,
    phase: "CODING",
    takingPart: true,
    problems: [
      problem("A", { status: "solved" }),
      problem("B", { status: "pretests", wrongAttempts: 1, points: 1000 }),
      problem("C", { status: "tried", wrongAttempts: 2, points: 1500 }),
      problem("D", { status: "testing", points: 2000 }),
      problem("E", { name: null, points: 2500 }),
    ],
    standings: STANDINGS,
    ...overrides,
  };
}

describe("LiveContest", () => {
  test("heads the page with the round, its rules and the time it has left", () => {
    const html = renderHtml(<LiveContest initial={view()} serverNow={NOW} />);
    const header = html.match(/<section aria-label="The round"[\s\S]*?<\/section>/)?.[0] ?? "";

    expect(visibleTextOf(header)).toBe(
      "Codeforces · you're inHello 2027Today, 20:05 IST · CF rules · 2 h 30 minEnds in01:35:00On Codeforces",
    );
    expect(header).toContain('href="https://codeforces.com/contest/2306"');
    expect(header).toContain('role="timer"');
  });

  test("lists each problem with its points, how it stands for you, and a way to open it", () => {
    const text = spokenTextOf(renderHtml(<LiveContest initial={view()} serverNow={NOW} />));

    expect(text).toContain("AProblem A name500AcceptedOpen problem A");
    expect(text).toContain("BProblem B name1000Pretests passed · 1 wrongOpen problem B");
    expect(text).toContain("CProblem C name15002 wrongOpen problem C");
    expect(text).toContain("DProblem D name2000TestingOpen problem D");
    expect(text).toContain("EProblem E2500Not triedOpen problem E");
  });

  test("says a failure on test 1 as that, beside the wrong attempts Codeforces does count", () => {
    const problems = [
      problem("F", { status: "tried", failedTest1: 1 }),
      problem("G", { status: "solved", wrongAttempts: 1, failedTest1: 2 }),
      problem("H", { status: "tried", wrongAttempts: 2, failedTest1: 1 }),
      problem("I", { status: "pretests", failedTest1: 1 }),
    ];
    const text = spokenTextOf(renderHtml(<LiveContest initial={view({ problems })} serverNow={NOW} />));

    expect(text).toContain("FProblem F name500failed test 1Open problem F");
    expect(text).toContain("GProblem G name500Accepted · 1 wrong · failed test 1 ×2Open problem G");
    expect(text).toContain("HProblem H name5002 wrong · failed test 1Open problem H");
    expect(text).toContain("IProblem I name500Pretests passed · failed test 1Open problem I");
    expect(text).not.toContain("1 wrongOpen problem F");
  });

  test("lets a long status wrap beside the name instead of pushing Open out of the card on a phone", () => {
    const problems = [problem("A", { status: "solved", wrongAttempts: 1, failedTest1: 2 })];
    const html = renderHtml(<LiveContest initial={view({ problems })} serverNow={NOW} />);
    const row = html.match(/<li class="flex items-center[^>]*>[\s\S]*?<\/li>/)?.[0] ?? "";
    const open = row.match(/<a[^>]*>Open/)?.[0] ?? "";

    // Nothing in the row refuses to shrink except the letter and the Open button, and the points are never hidden.
    expect(row).not.toMatch(/class="[^"]*(?:^|\s)(?:truncate|hidden|sm:inline)(?:\s|")/);
    expect(row.match(/<(?:span|a) class="[^"]*(?:^|\s)shrink-0(?:\s|")[^"]*"/g)).toHaveLength(2);
    expect(open).toContain("shrink-0");
    expect(row).toMatch(/<span class="[^"]*break-words[^"]*">Problem A name/);
    expect(visibleTextOf(row)).toContain("Problem A name500Accepted · 1 wrong · failed test 1 ×2Open");
  });

  test("opens each problem in the workspace", () => {
    const html = renderHtml(<LiveContest initial={view()} serverNow={NOW} />);

    expect(html).toContain('href="/problems/2306A"');
    expect(html).toContain('href="/problems/2306E"');
  });

  test("shows your friends' standings with how fresh they are", () => {
    const text = textOf(renderHtml(<LiveContest initial={view()} serverNow={NOW} />));

    expect(text).toContain("Your friends' standings");
    expect(text).toContain("Updated 1 min ago");
    expect(text).toContain("Asish_Uchiha (you)");
  });

  test("leaves the points out of rounds not scored by them", () => {
    const text = textOf(renderHtml(<LiveContest initial={view({ kind: "ICPC" })} serverNow={NOW} />));

    expect(text).not.toContain("Points as the round scores them");
  });

  test("says when the problems and standings will show, before the round starts", () => {
    const upcoming = view({ startAt: NOW + 3_600_000, phase: "BEFORE", problems: [], standings: null });
    const text = textOf(renderHtml(<LiveContest initial={upcoming} serverNow={NOW} />));

    expect(text).toContain("Starts in01:00:00");
    expect(text).toContain("The problems show once the round starts and Codeforces lists them.");
    expect(text).toContain("The standings show once the round starts.");
  });

  test("says the standings are for rounds you take part in", () => {
    const text = textOf(
      renderHtml(<LiveContest initial={view({ takingPart: false, standings: null })} serverNow={NOW} />),
    );

    expect(text).toContain("register on Codeforces, submit to it, or open this view while it runs");
    expect(text).not.toContain("you're in");
  });

  test("says the round is in system testing, then finished, once it's over", () => {
    const over = { startAt: NOW - 4 * 3_600_000 };
    const testing = textOf(
      renderHtml(<LiveContest initial={view({ ...over, phase: "SYSTEM_TEST" })} serverNow={NOW} />),
    );
    const finished = textOf(renderHtml(<LiveContest initial={view({ ...over, phase: "FINISHED" })} serverNow={NOW} />));

    expect(testing).toContain("Round overSystem testing");
    expect(finished).toContain("Round overFinished");
  });

  describe("a finished round with nothing read yet", () => {
    const bare: Partial<LiveView> = { startAt: NOW - 4 * 3_600_000, phase: "FINISHED", problems: [], standings: null };

    test("says it's reading the problems and standings from Codeforces, not that the round hasn't started", () => {
      const text = textOf(renderHtml(<LiveContest initial={view(bare)} serverNow={NOW} />));

      expect(text).toContain("Reading the round's problems from Codeforces…");
      expect(text).toContain("Reading the standings from Codeforces…");
      expect(text).not.toContain("once the round starts");
    });

    test("tells a round you weren't in what its standings are for, and that its problems wait for the sync", () => {
      const text = textOf(renderHtml(<LiveContest initial={view({ ...bare, takingPart: false })} serverNow={NOW} />));

      expect(text).toContain("The round's problems appear after the next sync.");
      expect(text).toContain("open this view while it runs");
      expect(text).not.toContain("Reading");
    });
  });

  test("doesn't claim a running round's standings wait for its start", () => {
    const text = textOf(renderHtml(<LiveContest initial={view({ standings: null, problems: [] })} serverNow={NOW} />));

    expect(text).toContain("The standings show once they have been read, within a few minutes.");
    expect(text).toContain("The problems show once Codeforces' standings have been read, within a few minutes.");
    expect(text).not.toContain("once the round starts");
  });

  test("keeps an empty live region for poll errors", () => {
    const html = renderHtml(<LiveContest initial={view()} serverNow={NOW} />);

    expect(html).toContain('<div role="status"></div>');
  });
});

describe("LivePanel", () => {
  test("shows the round, your rank, the time left and the way into the contest view", () => {
    const html = renderHtml(<LivePanel initial={view()} serverNow={NOW} />);
    const head = html.match(/^[\s\S]*?Open contest view<\/a>/)?.[0] ?? "";

    expect(html).toContain('aria-label="Your running contest"');
    expect(visibleTextOf(head)).toBe(
      "You're in · CodeforcesHello 2027Rank 812 · CF rules · 2 h 30 minEnds in01:35:00Open contest view",
    );
    expect(html).toContain('href="/contests/2306"');
  });

  test("marks each problem in a sign and in words, never colour alone", () => {
    const html = renderHtml(<LivePanel initial={view()} serverNow={NOW} />);
    const list = html.match(/<ul aria-label="Your problems"[\s\S]*?<\/ul>/)?.[0] ?? "";

    expect(visibleTextOf(list)).toBe("A✓B✓C−2D…E");
    expect(spokenTextOf(list)).toBe(
      "A: AcceptedB: Pretests passed, 1 wrongC: Tried, 2 wrongD: TestingE: Not tried",
    );
    expect(list).toContain('href="/problems/2306C"');
  });

  test("marks a problem you only failed on test 1 with a cross, not a minus count, and says why", () => {
    const problems = [
      problem("F", { status: "tried", failedTest1: 1 }),
      problem("G", { status: "tried", wrongAttempts: 2, failedTest1: 1 }),
    ];
    const html = renderHtml(<LivePanel initial={view({ problems })} serverNow={NOW} />);
    const list = html.match(/<ul aria-label="Your problems"[\s\S]*?<\/ul>/)?.[0] ?? "";

    expect(visibleTextOf(list)).toBe("F✗G−2");
    expect(spokenTextOf(list)).toBe("F: Tried, failed test 1G: Tried, 2 wrong, failed test 1");
  });

  test("leaves the rank out before your first line in the standings", () => {
    const text = textOf(renderHtml(<LivePanel initial={view({ standings: null })} serverNow={NOW} />));

    expect(text).not.toContain("Rank");
    expect(text).not.toContain("Updated");
  });

  test("says how fresh the rank is", () => {
    const text = textOf(renderHtml(<LivePanel initial={view()} serverNow={NOW} />));

    expect(text).toContain("Updated 1 min ago");
  });
});
