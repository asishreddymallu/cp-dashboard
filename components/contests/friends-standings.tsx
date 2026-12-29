import { WarnIcon } from "@/components/ui/icons";
import { rankTextClass } from "@/components/ui/rating-chip";
import type { ContestKind } from "@/lib/codeforces/rows";
import { cellLabel, cellView, type CellView } from "@/lib/contests/cells";
import type { StandingsLine, StandingsTable } from "@/lib/contests/live-protocol";
import { UpdatedAgo } from "./updated-ago";

interface FriendsStandingsProps {
  table: StandingsTable;
  kind: ContestKind | null;
  serverNow: number;
}

const FRIENDS_FROM: Readonly<Record<StandingsTable["friendsFrom"], string>> = {
  api: "Friends from your Codeforces friends list, read once a day.",
  env: "Friends from CF_FRIEND_HANDLES.",
  none: "No friends set: add your Codeforces API key in Vercel (the README says how), or list handles in CF_FRIEND_HANDLES.",
};

/** What the # column is: the rank on Codeforces' standings page, not the rank a rating change was worked out at. */
const PLACE = "Place in the official standings";

const TONE: Readonly<Record<CellView["tone"], string>> = {
  solved: "text-ok",
  failed: "text-bad",
  empty: "text-text-muted",
};

/**
 * Your line and your friends', as Codeforces' "show friends" standings show
 * them: rank, handle in its rank colour, points (and penalty under ICPC
 * rules), then each problem's cell. A table on wider screens; at phone width
 * each line stacks, so nothing scrolls sideways.
 */
export function FriendsStandings({ table, kind, serverNow }: FriendsStandingsProps) {
  const icpc = kind === "ICPC";
  const onPretests = table.lines.some((line) => line.cells.some((cell) => cell.preliminary && cell.points > 0));
  return (
    <div className="flex flex-col gap-3 px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <UpdatedAgo at={table.fetchedAt} serverNow={serverNow} final={table.final} settled={table.settled} />
        {table.error ? (
          <span className="flex items-start gap-1.5 text-meta text-warn">
            <WarnIcon className="mt-0.5 shrink-0" />
            Couldn&apos;t read the standings just now: {table.error}
          </span>
        ) : null}
      </div>
      {table.lines.length === 0 ? (
        <p className="text-text-muted">
          {table.fetchedAt === null
            ? "The standings show once Codeforces has them."
            : "Nobody you follow is in the standings yet, you included: they list contestants once they've submitted."}
        </p>
      ) : (
        <>
          <table className="hidden w-full border-collapse text-sm sm:table">
            <caption className="sr-only">Your and your friends&apos; standings</caption>
            <thead>
              <tr className="border-b border-border-subtle text-left text-xs text-text-muted">
                <th scope="col" title={PLACE} className="py-2 pr-3 font-medium">
                  <span aria-hidden="true">#</span>
                  <span className="sr-only">{PLACE}</span>
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">Who</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">=</th>
                {icpc ? <th scope="col" className="py-2 pr-3 text-right font-medium">Penalty</th> : null}
                {table.problems.map((index) => (
                  <th key={index} scope="col" className="py-2 text-center font-mono font-medium">
                    {index}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.lines.map((line) => (
                <tr
                  key={line.handles.join(" ")}
                  className={`border-b border-border-subtle last:border-b-0 ${line.yours ? "bg-surface-hover" : ""}`}
                >
                  <td className="py-2 pr-3 font-mono text-text-muted">{line.rank}</td>
                  <th scope="row" className="py-2 pr-3 text-left font-medium">
                    <Handles line={line} />
                  </th>
                  <td className="py-2 pr-3 text-right font-mono">{Math.round(line.points)}</td>
                  {icpc ? <td className="py-2 pr-3 text-right font-mono text-text-muted">{line.penalty}</td> : null}
                  {table.problems.map((index, column) => {
                    const cell = line.cells[column];
                    return <Cell key={index} index={index} view={cell ? cellView(cell, kind) : null} kind={kind} />;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="flex flex-col sm:hidden">
            {table.lines.map((line) => (
              <li
                key={line.handles.join(" ")}
                className={`flex flex-col gap-1.5 border-b border-border-subtle py-2.5 last:border-b-0 ${line.yours ? "bg-surface-hover" : ""}`}
              >
                <span className="flex items-baseline gap-2">
                  <span className="font-mono text-text-muted">
                    <span className="sr-only">Place </span>
                    {line.rank}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium">
                    <Handles line={line} />
                  </span>
                  <span className="font-mono">{Math.round(line.points)}</span>
                </span>
                <span className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-meta">
                  {table.problems.map((index, column) => {
                    const cell = line.cells[column];
                    const view = cell ? cellView(cell, kind) : null;
                    if (!view || view.tone === "empty") return null;
                    return (
                      <span key={index} className={TONE[view.tone]} aria-label={cellLabel(index, view, kind)}>
                        {index} {view.text}
                        {view.preliminary ? "*" : ""}
                      </span>
                    );
                  })}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="text-meta text-text-muted">
        {onPretests ? "Results are on pretests until the system tests (marked * at phone width). " : ""}
        {FRIENDS_FROM[table.friendsFrom]} Only official contestants show: Codeforces leaves virtual and unofficial
        participants out of the standings it serves without a key. Places are in Codeforces&apos; official standings
        as of the read above, which can differ from the rank your rating change was worked out at.
      </p>
    </div>
  );
}

function Handles({ line }: { line: StandingsLine }) {
  return (
    <>
      <span className={rankTextClass(line.rating)}>{line.handles.join(", ")}</span>
      {line.yours ? <span className="text-text-muted"> (you)</span> : null}
    </>
  );
}

function Cell({ index, view, kind }: { index: string; view: CellView | null; kind: ContestKind | null }) {
  if (!view || view.tone === "empty") return <td className="py-2 text-center" aria-label={`${index}: not tried`} />;
  return (
    <td className="py-2 text-center" aria-label={cellLabel(index, view, kind)}>
      <span className={`flex flex-col items-center leading-tight font-mono ${TONE[view.tone]}`}>
        <span className={view.preliminary ? "underline decoration-dotted underline-offset-2" : undefined}>{view.text}</span>
        {view.time ? <span className="text-xs text-text-muted">{view.time}</span> : null}
      </span>
    </td>
  );
}
