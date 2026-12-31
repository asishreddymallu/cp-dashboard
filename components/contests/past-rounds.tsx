import Link from "next/link";
import { Card } from "@/components/ui/card";
import type { ContestKind } from "@/lib/codeforces/rows";
import { formatStart } from "@/lib/contests/format";
import type { StandingsTable } from "@/lib/contests/live-protocol";
import { LAST_ROUND_SHOWN_MS, type PastRound, type PastRoundsLoad } from "@/lib/contests/rounds";
import { LoadError } from "@/components/ui/load-error";
import { FriendsStandings } from "./friends-standings";

const MINUS = "\u2212";
const SECONDARY =
  "inline-flex h-9 shrink-0 items-center rounded-control border border-border-strong px-3 text-sm font-medium whitespace-nowrap text-text hover:bg-surface-hover";

/**
 * How a round went, in a line: your place in the standings (the number the
 * friends table shows), problems solved, and the rating change once
 * Codeforces publishes it, with the rank it was worked out at when that
 * differs ("Rank 3876 · … · rated at rank 4574"). Without a standings read,
 * the rated rank stands in, called what it is. A round Codeforces hasn't
 * rated 3 days after its end is taken as unrated for you.
 */
export function RoundOutcome({ round, now }: { round: PastRound; now: number }) {
  if (!round.submitted) return <>Registered, didn&apos;t submit: unrated</>;
  const finished = round.phase === "FINISHED";
  const solved = `${round.solved} solved${finished ? "" : " on pretests"}`;
  const rank = round.standingsRank ?? round.ratedRank;
  const rankWord = round.standingsRank === null ? "Rated rank" : "Rank";
  return (
    <>
      {rank !== null ? `${rankWord} ${rank} · ` : ""}
      {solved} · <RatingChange round={round} now={now} />
    </>
  );
}

function RatingChange({ round, now }: { round: PastRound; now: number }) {
  if (round.rating) {
    const delta = round.rating.new - round.rating.old;
    const signed = delta >= 0 ? `+${delta}` : `${MINUS}${-delta}`;
    return (
      <>
        {round.rating.old} → {round.rating.new}{" "}
        <span className={delta >= 0 ? "text-ok" : "text-bad"}>({signed})</span>
        {round.standingsRank !== null && round.ratedRank !== null && round.standingsRank !== round.ratedRank
          ? ` · rated at rank ${round.ratedRank}`
          : ""}
      </>
    );
  }
  if (round.phase !== "FINISHED") return <>system testing</>;
  return <>{now - round.endAt < LAST_ROUND_SHOWN_MS ? "rating change not published yet" : "unrated"}</>;
}

interface LastRoundCardProps {
  round: PastRound;
  /** Its standings with your friends: final once the round is; null when there are none. */
  standings: StandingsTable | null;
  kind: ContestKind | null;
  /** The server's clock at render (epoch ms). */
  now: number;
}

/** Today's card for your last round, for 3 days after it: how it went and the final friends table. */
export function LastRoundCard({ round, standings, kind, now }: LastRoundCardProps) {
  return (
    <Card title="Last round" meta={formatStart(round.startAt, now)}>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-b border-border-subtle px-5 py-4">
        <div className="flex min-w-0 flex-[1_1_18rem] flex-col gap-1">
          <span className="font-semibold">{round.name}</span>
          <span className="text-text-muted">
            <RoundOutcome round={round} now={now} />
          </span>
        </div>
        <Link href={`/contests/${round.contestId}`} className={SECONDARY}>
          Open contest view
        </Link>
      </div>
      {standings ? (
        <FriendsStandings table={standings} kind={kind} serverNow={now} />
      ) : (
        <p className="px-5 py-4 text-text-muted">
          The final standings aren&apos;t read yet: open the contest view to read them now, or the next sync brings them.
        </p>
      )}
    </Card>
  );
}

/** /contests' list of your rounds that have ended, each opening its contest view. */
export function RecentRoundsCard({ load, now }: { load: PastRoundsLoad; now: number }) {
  return (
    <Card title="Your recent rounds" meta="Codeforces">
      {!load.ok ? (
        <LoadError error={load.error} />
      ) : load.rounds.length === 0 ? (
        <p className="px-5 py-4 text-text-muted">
          Rounds you register for or submit to show here once they end.
        </p>
      ) : (
        <ul>
          {load.rounds.map((round) => (
            <li
              key={round.contestId}
              className="flex items-center gap-3 border-b border-border-subtle px-5 py-3 last:border-b-0 sm:gap-3.5"
            >
              <span className="w-9 shrink-0 font-mono text-xs text-text-muted">CF</span>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate font-medium">{round.name}</span>
                <span className="text-meta text-text-muted">
                  <RoundOutcome round={round} now={now} />
                </span>
              </div>
              <span className="hidden shrink-0 font-mono text-meta text-text-muted sm:inline">
                {formatStart(round.startAt, now)}
              </span>
              <Link href={`/contests/${round.contestId}`} className={SECONDARY}>
                Open<span className="sr-only"> {round.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
