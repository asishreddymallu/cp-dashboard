import Link from "next/link";
import { Card } from "@/components/ui/card";
import { CrossIcon } from "@/components/ui/icons";
import { contestEnd, contestFacts, contestState, formatStart, registerUrl } from "@/lib/contests/format";
import { BANNER_AHEAD_MS, type CalendarLoad, type ContestSummary } from "@/lib/contests/load";
import { Countdown } from "./countdown";

/** Rows settle in 30 ms apart (craft rules), at most this many steps. */
const STAGGER_MS = 30;
const STAGGER_STEPS = 10;
/** Today's Upcoming card shows this many rounds; /contests shows them all. */
export const UPCOMING_SHOWN = 5;
const BAR = "rounded-kbd bg-surface-active motion-safe:animate-pulse";
const SECONDARY =
  "inline-flex h-9 shrink-0 items-center rounded-control border border-border-strong px-3 text-sm font-medium whitespace-nowrap text-text hover:bg-surface-hover";

interface ContestRowsProps {
  contests: readonly ContestSummary[];
  /** The server's clock at render (epoch ms). */
  now: number;
}

/**
 * Codeforces rounds as rows (the Today mockup's Upcoming list): the platform,
 * the name with, under it, the start in India (with a countdown within 24 h),
 * the division, rules and length, and the one thing to do: Register on
 * Codeforces, or open a running round's view. The start lives in the text
 * under the name at every width, never in a column a breakpoint can hide; a
 * long name wraps.
 */
export function ContestRows({ contests, now }: ContestRowsProps) {
  return (
    <ul>
      {contests.map((contest, index) => {
        const running = contestState(contest, now) === "running";
        return (
          <li
            key={contest.contestId}
            style={index === 0 ? undefined : { animationDelay: `${Math.min(index, STAGGER_STEPS) * STAGGER_MS}ms` }}
            className="flex items-center gap-3 border-b border-border-subtle px-5 py-3 last:border-b-0 motion-safe:animate-chip-in sm:gap-3.5"
          >
            <span className="w-9 shrink-0 font-mono text-xs text-text-muted">CF</span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="font-medium break-words">{contest.name}</span>
              <span className="text-meta text-text-muted">
                <Timing contest={contest} now={now} running={running} />
                {" · "}
                {contestFacts(contest.name, contest.kind, contest.durationS)}
                {contest.registered === true ? " · registered" : ""}
              </span>
            </div>
            {running ? (
              <Link href={`/contests/${contest.contestId}`} className={SECONDARY}>
                Open<span className="sr-only"> {contest.name}</span>
              </Link>
            ) : contest.registered === true ? null : (
              <a href={registerUrl(contest.contestId)} target="_blank" rel="noopener noreferrer" className={SECONDARY}>
                Register<span className="sr-only"> for {contest.name} on Codeforces (opens in a new tab)</span>
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** "Today, 20:05 IST · starts in 01:42:10" (the countdown only within 24 h), or "Running now · ends in 01:00:00". */
function Timing({ contest, now, running }: { contest: ContestSummary; now: number; running: boolean }) {
  if (running) {
    return (
      <>
        Running now · ends in{" "}
        <Countdown to={contestEnd(contest)} serverNow={now} refreshAtZero className="text-accent" />
      </>
    );
  }
  const soon = contest.startAt - now <= BANNER_AHEAD_MS;
  return (
    <>
      {formatStart(contest.startAt, now)} IST
      {soon ? (
        <>
          {" · starts in "}
          <Countdown to={contest.startAt} serverNow={now} refreshAtZero className="text-accent" />
        </>
      ) : null}
    </>
  );
}

interface UpcomingCardProps {
  load: CalendarLoad;
  now: number;
}

/** Today's Upcoming card: the next few Codeforces rounds, and a way to all of them. */
export function UpcomingCard({ load, now }: UpcomingCardProps) {
  return (
    <Card title="Upcoming" meta="Codeforces, next two weeks">
      {!load.ok ? (
        <LoadError error={load.error} />
      ) : load.contests.length === 0 ? (
        <p className="px-5 py-4 text-text-muted">No Codeforces rounds in the next two weeks.</p>
      ) : (
        <>
          <ContestRows contests={load.contests.slice(0, UPCOMING_SHOWN)} now={now} />
          {load.contests.length > UPCOMING_SHOWN ? (
            <div className="border-t border-border-subtle px-5 py-3">
              <Link href="/contests" className="-ml-2 inline-flex h-9 items-center rounded-control px-2 font-medium text-text-soft hover:bg-surface-hover hover:text-text">
                All {load.contests.length} contests
              </Link>
            </div>
          ) : null}
        </>
      )}
    </Card>
  );
}

export function LoadError({ error }: { error: string }) {
  return (
    <p role="alert" className="flex items-start gap-2 px-5 py-4 text-bad">
      <CrossIcon className="mt-0.75 shrink-0" />
      {error}
    </p>
  );
}

/** Holds a contest list's place while it loads. */
export function ContestRowsSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col">
      {["w-48", "w-40", "w-56"].map((width) => (
        <div key={width} className="flex items-center gap-3.5 border-b border-border-subtle px-5 py-3.5 last:border-b-0">
          <span className={`h-3 w-6 ${BAR}`} />
          <span className="flex flex-1 flex-col gap-2">
            <span className={`h-3.5 ${width} ${BAR}`} />
            <span className={`h-3 w-28 ${BAR}`} />
          </span>
          <span className={`h-9 w-20 ${BAR}`} />
        </div>
      ))}
    </div>
  );
}
