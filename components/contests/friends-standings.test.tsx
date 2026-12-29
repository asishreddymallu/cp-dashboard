import { describe, expect, test, vi } from "vitest";
import type { StandingsLine, StandingsTable } from "@/lib/contests/live-protocol";
import { renderHtml, spokenTextOf, textOf, visibleTextOf } from "@/test/render";
import { FriendsStandings } from "./friends-standings";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const NOW = Date.parse("2027-01-05T15:30:00.000Z");

function line(overrides: Partial<StandingsLine> = {}): StandingsLine {
  return {
    handles: ["Asish_Uchiha"],
    rank: 812,
    points: 1708,
    penalty: 0,
    yours: true,
    rating: 1650,
    cells: [
      { points: 496, rejected: 0, preliminary: true, time: 240 },
      { points: 0, rejected: 2, preliminary: false, time: null },
      { points: 0, rejected: 0, preliminary: false, time: null },
    ],
    ...overrides,
  };
}

function table(overrides: Partial<StandingsTable> = {}): StandingsTable {
  return {
    problems: ["A", "B", "C"],
    lines: [line(), line({ handles: ["tourist"], rank: 3, points: 2950, yours: false, rating: 3800 })],
    fetchedAt: new Date(NOW - 2 * 60_000).toISOString(),
    final: false,
    settled: false,
    error: null,
    friendsFrom: "api",
    ...overrides,
  };
}

/** The wide table only: the phone list repeats every line. */
function tableHtml(html: string): string {
  return html.match(/<table[\s\S]*<\/table>/)?.[0] ?? "";
}

describe("FriendsStandings", () => {
  test("says how fresh the table is and where the friends come from", () => {
    const text = textOf(renderHtml(<FriendsStandings table={table()} kind="CF" serverNow={NOW} />));

    expect(text).toContain("Updated 2 min ago");
    expect(text).toContain("Friends from your Codeforces friends list, read once a day.");
    expect(text).toContain("Only official contestants show");
  });

  test("shows each line's rank, handle, points and cells as Codeforces does under CF rules", () => {
    const html = tableHtml(renderHtml(<FriendsStandings table={table()} kind="CF" serverNow={NOW} />));

    expect(visibleTextOf(html)).toContain("812Asish_Uchiha (you)17084960:04−2");
    expect(visibleTextOf(html)).toContain("3tourist2950");
    expect(html).not.toContain("Penalty");
  });

  test("names the # column for what it is: a place in the official standings", () => {
    const html = tableHtml(renderHtml(<FriendsStandings table={table()} kind="CF" serverNow={NOW} />));
    const header = html.match(/<th[^>]*>(?:(?!<\/th>)[\s\S])*Place in the official standings[\s\S]*?<\/th>/)?.[0] ?? "";

    expect(header).toContain('title="Place in the official standings"');
    expect(visibleTextOf(header)).toBe("#");
    expect(spokenTextOf(header)).toContain("Place in the official standings");
  });

  test("says in the note that a place here can differ from the rank a rating change was worked out at", () => {
    const text = textOf(renderHtml(<FriendsStandings table={table()} kind="CF" serverNow={NOW} />));

    expect(text).toContain(
      "Places are in Codeforces' official standings as of the read above, which can differ from the rank your rating change was worked out at.",
    );
  });

  test("tells a screen reader a phone line's number is a place", () => {
    const list = renderHtml(<FriendsStandings table={table()} kind="CF" serverNow={NOW} />).match(
      /<ul class="flex flex-col sm:hidden">[\s\S]*<\/ul>/,
    )?.[0];

    expect(spokenTextOf(list ?? "")).toContain("Place 812Asish_Uchiha (you)");
  });

  test("colours each handle by its rank, and marks your line", () => {
    const html = tableHtml(renderHtml(<FriendsStandings table={table()} kind="CF" serverNow={NOW} />));

    expect(html).toContain('<span class="text-rank-expert">Asish_Uchiha</span>');
    expect(html).toContain('<span class="text-rank-grandmaster">tourist</span>');
    expect(html.match(/<tr class="[^"]*bg-surface-hover/g)).toHaveLength(1);
  });

  test("adds the penalty and writes + and −n under ICPC rules", () => {
    const icpc = table({
      lines: [
        line({
          penalty: 47,
          cells: [
            { points: 1, rejected: 1, preliminary: false, time: 1800 },
            { points: 0, rejected: 3, preliminary: false, time: null },
            { points: 1, rejected: 0, preliminary: false, time: 3900 },
          ],
        }),
      ],
    });
    const html = tableHtml(renderHtml(<FriendsStandings table={icpc} kind="ICPC" serverNow={NOW} />));

    expect(html).toContain("Penalty");
    expect(visibleTextOf(html)).toContain("812Asish_Uchiha (you)170847+10:30−3+1:05");
  });

  test("tells a screen reader what each cell means, pretests included", () => {
    const html = tableHtml(renderHtml(<FriendsStandings table={table()} kind="CF" serverNow={NOW} />));

    expect(html).toContain('aria-label="A: 496 points at 0:04, on pretests"');
    expect(html).toContain('aria-label="B: 2 failed tries"');
    expect(html).toContain('aria-label="C: not tried"');
  });

  test("underlines results still on pretests, and says so", () => {
    const html = renderHtml(<FriendsStandings table={table()} kind="CF" serverNow={NOW} />);

    expect(html).toContain('<span class="underline decoration-dotted underline-offset-2">496</span>');
    expect(textOf(html)).toContain("Results are on pretests until the system tests");
  });

  test("stacks each line at phone width, leaving untried problems out", () => {
    const html = renderHtml(<FriendsStandings table={table()} kind="CF" serverNow={NOW} />);
    const list = html.match(/<ul class="flex flex-col sm:hidden">[\s\S]*<\/ul>/)?.[0] ?? "";

    expect(spokenTextOf(list)).toContain("812Asish_Uchiha (you)1708A 496*B −2");
    expect(list).not.toContain("C ");
  });

  test("calls a table read 2 days after the round's end the final standings", () => {
    const html = renderHtml(<FriendsStandings table={table({ final: true, settled: true })} kind="CF" serverNow={NOW} />);

    expect(textOf(html)).toContain("Final standings, read 2 min ago");
  });

  test("says a table read just after the system tests will be read once more, as results can still change", () => {
    const html = renderHtml(<FriendsStandings table={table({ final: true, settled: false })} kind="CF" serverNow={NOW} />);

    expect(textOf(html)).toContain("Read 2 min ago, after the system tests · read once more 2 days after the round");
    expect(textOf(html)).not.toContain("Final standings");
  });

  test("says Updated while the round's results are still coming in", () => {
    const html = renderHtml(<FriendsStandings table={table()} kind="CF" serverNow={NOW} />);

    expect(textOf(html)).toContain("Updated 2 min ago");
  });

  test("keeps the last table and says why a read failed", () => {
    const html = renderHtml(
      <FriendsStandings table={table({ error: "Codeforces is busy" })} kind="CF" serverNow={NOW} />,
    );

    expect(textOf(html)).toContain("Couldn't read the standings just now: Codeforces is busy");
    expect(html).toContain("<table");
  });

  test("explains an empty table, before and after the first read", () => {
    const before = textOf(
      renderHtml(<FriendsStandings table={table({ lines: [], fetchedAt: null })} kind="CF" serverNow={NOW} />),
    );
    const after = textOf(renderHtml(<FriendsStandings table={table({ lines: [] })} kind="CF" serverNow={NOW} />));

    expect(before).toContain("Not read yet");
    expect(before).toContain("The standings show once Codeforces has them.");
    expect(after).toContain("Nobody you follow is in the standings yet");
  });

  test("says how to add friends when none are set", () => {
    const text = textOf(
      renderHtml(<FriendsStandings table={table({ friendsFrom: "none" })} kind="CF" serverNow={NOW} />),
    );

    expect(text).toContain("add your Codeforces API key in Vercel (the README says how), or list handles in CF_FRIEND_HANDLES");
  });
});
