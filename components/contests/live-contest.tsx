"use client";

import Link from "next/link";
import { Card } from "@/components/ui/card";
import { WarnIcon } from "@/components/ui/icons";
import { VerdictChip } from "@/components/ui/verdict-chip";
import { attemptNotes } from "@/lib/contests/attempts";
import { problemsEmptyText, standingsEmptyText } from "@/lib/contests/empty-states";
import { contestEnd, contestFacts, contestState, formatStart } from "@/lib/contests/format";
import type { LiveProblem, LiveView } from "@/lib/contests/live-protocol";
import { Countdown, useSecondClock } from "./countdown";
import { FriendsStandings } from "./friends-standings";
import { UpdatedAgo } from "./updated-ago";
import { useLiveView } from "./use-live-view";

interface LiveContestProps {
  initial: LiveView;
  /** The server's clock at render (epoch ms). */
  serverNow: number;
}

const SECONDARY =
  "inline-flex h-9 shrink-0 items-center rounded-control border border-border-strong px-3 text-sm font-medium whitespace-nowrap text-text hover:bg-surface-hover motion-safe:transition-[scale] motion-safe:duration-150 motion-safe:ease-out motion-safe:active:scale-[0.97]";

/**
 * A round's contest view (/contests/<id>): how long it has left, its problems
 * and how each stands for you, each opening the workspace (whose Submit goes
 * to the round's submit page), and your and your friends' standings.
 */
export function LiveContest({ initial, serverNow }: LiveContestProps) {
  const { view, error, reading } = useLiveView(initial, serverNow);
  const state = contestState(view, useSecondClock(serverNow));
  return (
    <>
      <RoundHeader view={view} serverNow={serverNow} />
      {/* Always in the page, so a screen reader hears an error when one is put in. */}
      <div role="status">{error ? <PollError error={error} /> : null}</div>
      <Card title="Problems" meta={view.kind === "CF" ? "Points as the round scores them" : undefined}>
        {view.problems.length === 0 ? (
          <p className="px-5 py-4 text-text-muted">{problemsEmptyText(state, reading)}</p>
        ) : (
          <ul>
            {view.problems.map((problem) => (
              <ProblemRow key={problem.problemId} problem={problem} />
            ))}
          </ul>
        )}
      </Card>
      <Card title="Your friends' standings" meta="Refreshed every 5 minutes">
        {view.standings ? (
          <FriendsStandings table={view.standings} kind={view.kind} serverNow={serverNow} />
        ) : (
          <p className="px-5 py-4 text-text-muted">{standingsEmptyText(view.takingPart, state, reading)}</p>
        )}
      </Card>
    </>
  );
}

/**
 * Today's live panel, in the contest banner's place while a round you're in
 * runs: the time left, each problem's status at a glance, your rank, and the
 * way into the contest view.
 */
export function LivePanel({ initial, serverNow }: LiveContestProps) {
  const { view, error } = useLiveView(initial, serverNow);
  const yours = view.standings?.lines.find((line) => line.yours);
  return (
    <section
      aria-label="Your running contest"
      className="flex flex-col gap-4 rounded-card border border-accent-border bg-accent-bg px-5 py-4.5 motion-safe:animate-chip-in"
    >
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="flex min-w-0 flex-[1_1_18rem] flex-col gap-1">
          <span className="text-xs font-semibold tracking-[0.06em] text-accent uppercase">
            You&apos;re in · Codeforces
          </span>
          <span className="text-lg font-semibold">{view.name}</span>
          <span className="text-text-muted">
            {yours ? `Rank ${yours.rank} · ` : ""}
            {contestFacts(view.name, view.kind, view.durationS)}
          </span>
        </div>
        <TimeLeft view={view} serverNow={serverNow} large />
        <Link
          href={`/contests/${view.contestId}`}
          className="inline-flex h-11 items-center rounded-button bg-accent px-5 font-semibold whitespace-nowrap text-accent-ink"
        >
          Open contest view
        </Link>
      </div>
      {view.problems.length > 0 ? (
        <ul aria-label="Your problems" className="flex flex-wrap gap-2">
          {view.problems.map((problem) => (
            <li key={problem.problemId}>
              <Link
                href={`/problems/${problem.problemId}`}
                className="inline-flex h-9 items-center gap-1.5 rounded-control border border-border-strong px-3 font-mono text-sm hover:bg-surface-hover"
              >
                {problem.index}
                <StatusMark problem={problem} />
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {view.standings ? (
        <UpdatedAgo
          at={view.standings.fetchedAt}
          serverNow={serverNow}
          final={view.standings.final}
          settled={view.standings.settled}
        />
      ) : null}
      <div role="status">{error ? <PollError error={error} /> : null}</div>
    </section>
  );
}

function RoundHeader({ view, serverNow }: { view: LiveView; serverNow: number }) {
  return (
    <section
      aria-label="The round"
      className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-card border border-accent-border bg-accent-bg px-5 py-4.5"
    >
      <div className="flex min-w-0 flex-[1_1_20rem] flex-col gap-1">
        <span className="text-xs font-semibold tracking-[0.06em] text-accent uppercase">
          Codeforces{view.takingPart ? " · you're in" : ""}
        </span>
        <span className="text-lg font-semibold">{view.name}</span>
        <span className="text-text-muted">
          {formatStart(view.startAt, serverNow)} IST · {contestFacts(view.name, view.kind, view.durationS)}
        </span>
      </div>
      <TimeLeft view={view} serverNow={serverNow} large />
      <a
        href={`https://codeforces.com/contest/${view.contestId}`}
        target="_blank"
        rel="noopener noreferrer"
        className={SECONDARY}
      >
        On Codeforces<span className="sr-only"> (opens in a new tab)</span>
      </a>
    </section>
  );
}

/** "Starts in", "Ends in", "System testing" or "Finished", as the round stands now. */
function TimeLeft({ view, serverNow, large = false }: { view: LiveView; serverNow: number; large?: boolean }) {
  const now = useSecondClock(serverNow);
  const state = contestState(view, now);
  const figure = large ? "text-[28px] leading-none font-semibold text-accent" : "font-semibold text-accent";
  if (state === "over") {
    return (
      <div className="flex flex-col items-start gap-0.5 sm:items-end">
        <span className="text-xs text-text-muted">Round over</span>
        <span className="font-semibold">{view.phase === "FINISHED" ? "Finished" : "System testing"}</span>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-start gap-0.5 sm:items-end">
      <span className="text-xs text-text-muted">{state === "upcoming" ? "Starts in" : "Ends in"}</span>
      <Countdown
        to={state === "upcoming" ? view.startAt : contestEnd(view)}
        serverNow={serverNow}
        refreshAtZero
        className={figure}
      />
    </div>
  );
}

const STATUS_WORDS: Readonly<Record<LiveProblem["status"], string>> = {
  solved: "Accepted",
  pretests: "Pretests passed",
  tried: "Tried",
  testing: "Testing",
  none: "Not tried",
};

function ProblemRow({ problem }: { problem: LiveProblem }) {
  return (
    <li className="flex items-center gap-3 border-b border-border-subtle px-5 py-3 last:border-b-0 sm:gap-3.5">
      <span className="w-8 shrink-0 font-mono text-text-muted">{problem.index}</span>
      {/*
       * On a phone the name sits over its points and status; from sm they
       * share a line. Only the letter and Open refuse to shrink, so a long
       * status ("Accepted · 1 wrong · failed test 1 ×2") wraps instead of
       * pushing Open out of the card, and the points never hide.
       */}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3.5">
        <span className="min-w-0 font-medium break-words sm:flex-1">{problem.name ?? `Problem ${problem.index}`}</span>
        <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
          {problem.points !== null ? (
            <span className="font-mono text-meta text-text-muted">{problem.points}</span>
          ) : null}
          <StatusChip problem={problem} />
        </span>
      </div>
      <Link href={`/problems/${problem.problemId}`} className={SECONDARY}>
        Open<span className="sr-only"> problem {problem.index}</span>
      </Link>
    </li>
  );
}

function StatusChip({ problem }: { problem: LiveProblem }) {
  const notes = attemptNotes(problem);
  if (problem.status === "solved" || problem.status === "pretests") {
    return <VerdictChip verdict="ok" label={[STATUS_WORDS[problem.status], ...notes].join(" · ")} />;
  }
  if (problem.status === "tried") return <VerdictChip verdict="bad" label={notes.join(" · ")} />;
  if (problem.status === "testing") return <VerdictChip verdict="neutral" label="Testing" />;
  return <span className="text-meta text-text-muted">Not tried</span>;
}

/**
 * A problem's status in a word or sign, for Today's panel: never colour
 * alone. Tried and failed shows the wrong attempts Codeforces counts as −N,
 * or a cross when every try failed on test 1 (which it doesn't count); the
 * words for a screen reader say both.
 */
function StatusMark({ problem }: { problem: LiveProblem }) {
  const marks: Readonly<Record<LiveProblem["status"], { text: string; tone: string }>> = {
    solved: { text: "✓", tone: "text-ok" },
    pretests: { text: "✓", tone: "text-ok" },
    tried: { text: problem.wrongAttempts > 0 ? `\u2212${problem.wrongAttempts}` : "✗", tone: "text-bad" },
    testing: { text: "…", tone: "text-text-muted" },
    none: { text: "", tone: "" },
  };
  const mark = marks[problem.status];
  const notes = attemptNotes(problem);
  return (
    <>
      {mark.text ? (
        <span aria-hidden="true" className={mark.tone}>
          {mark.text}
        </span>
      ) : null}
      <span className="sr-only">: {[STATUS_WORDS[problem.status], ...notes].join(", ")}</span>
    </>
  );
}

function PollError({ error }: { error: string }) {
  return (
    <p className="flex items-start gap-2 text-meta text-warn">
      <WarnIcon className="mt-0.5 shrink-0" />
      Couldn&apos;t update just now: {error}
    </p>
  );
}
