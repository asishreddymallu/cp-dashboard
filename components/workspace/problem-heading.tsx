import { Countdown } from "@/components/contests/countdown";
import { RatingChip } from "@/components/ui/rating-chip";
import type { RunningRound } from "@/lib/contests/load";
import { formatMemoryLimit, formatTimeLimit, nameFromTitle } from "@/lib/workspace/format";
import type { WorkspaceProblem, WorkspaceStatement } from "@/lib/workspace/load";

interface ProblemHeadingProps {
  problemId: string;
  /** Null until a sync brings the problem in. */
  problem: WorkspaceProblem | null;
  /** Null until the capture script sends the problem's page. */
  statement: WorkspaceStatement | null;
  /** Tried and not solved yet: the problem is on Today's upsolve queue. */
  inUpsolveQueue?: boolean;
  /** The problem's round, while it runs, and the server's clock: the time left shows. */
  round?: { round: RunningRound; serverNow: number } | null;
}

/**
 * The top bar's title: the id, name and rating chip, with the tags and limits
 * underneath, and whether it's in the upsolve queue (the workspace mockup).
 * The name comes from the sync, else from the captured statement.
 */
export function ProblemHeading({ problemId, problem, statement, inUpsolveQueue = false, round = null }: ProblemHeadingProps) {
  const name = problem?.name ?? (statement ? nameFromTitle(statement.title) : null);
  const rating = problem?.rating ?? null;
  const timeLimitMs = statement?.timeLimitMs ?? null;
  const memoryLimitMb = statement?.memoryLimitMb ?? null;
  const facts = [
    ...(problem?.tags ?? []),
    ...(timeLimitMs === null ? [] : [formatTimeLimit(timeLimitMs)]),
    ...(memoryLimitMb === null ? [] : [formatMemoryLimit(memoryLimitMb)]),
    ...(inUpsolveQueue ? ["in your upsolve queue"] : []),
  ];

  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <h1 className="flex min-w-0 flex-wrap items-baseline gap-x-2.5">
          <span className="font-mono text-text-muted">{problemId}</span>
          {name ? <span className="text-base font-semibold">{name}</span> : null}
        </h1>
        {rating === null ? null : <RatingChip rating={rating} />}
      </div>
      {facts.length > 0 ? <p className="text-xs text-text-muted">{facts.join(" · ")}</p> : null}
      {round ? (
        <p className="text-xs text-text-muted">
          {round.round.name} ·{" "}
          <Countdown to={round.round.endAt} serverNow={round.serverNow} className="text-accent" /> left
        </p>
      ) : null}
    </div>
  );
}
