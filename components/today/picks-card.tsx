import Link from "next/link";
import { LoadError } from "@/components/contests/contest-list";
import { Card } from "@/components/ui/card";
import { RatingChip } from "@/components/ui/rating-chip";
import { VerdictChip } from "@/components/ui/verdict-chip";
import type { PickChange } from "@/lib/picks/change";
import type { PicksLoad, TodayPick } from "@/lib/picks/service";
import { PickActions } from "./pick-actions";

type PickAction = (input: { slot: number }) => Promise<PickChange>;

interface PicksCardProps {
  load: PicksLoad;
  /** The Server Actions behind the buttons. */
  actions: { skip: PickAction; hide: PickAction; restore: PickAction };
}

const BAR = "rounded-kbd bg-surface-active motion-safe:animate-pulse";

/**
 * Today's picks: a few problems for today, each with why. Three aim at the
 * tags you miss most, one is a stretch on a tag you haven't practised lately.
 * Opening one goes to the workspace; solving it marks it done here.
 */
export function PicksCard({ load, actions }: PicksCardProps) {
  if (!load.ok) {
    return (
      <Card title="Today's picks">
        <LoadError error={load.error} />
      </Card>
    );
  }
  const { picks } = load.data;
  const showing = picks.filter((pick) => pick.state === "shown");
  const done = showing.filter((pick) => pick.done).length;
  return (
    <Card title="Today's picks" meta={showing.length === 0 ? undefined : `${done} of ${showing.length} done`}>
      {picks.length === 0 ? (
        <p className="px-5 py-4 text-text-muted">
          Nothing fits today: the problemset or your stats aren&apos;t in yet. Browse the problems meanwhile.
        </p>
      ) : (
        <ul>
          {picks.map((pick) => (
            <li key={pick.slot} className="border-b border-border-subtle last:border-b-0">
              {pick.state === "not_today" ? <HiddenPick pick={pick} actions={actions} /> : <Pick pick={pick} actions={actions} />}
            </li>
          ))}
        </ul>
      )}
      <div className="border-t border-border-subtle px-5 py-3">
        <Link
          href="/problems"
          className="-ml-2 inline-flex h-9 items-center rounded-control px-2 font-medium text-text-soft hover:bg-surface-hover hover:text-text"
        >
          {picks.length > 0 && done === showing.length && showing.length > 0 ? "All done: find more in Problems" : "Browse all problems"}
        </Link>
      </div>
    </Card>
  );
}

function Pick({ pick, actions }: { pick: TodayPick; actions: PicksCardProps["actions"] }) {
  return (
    <div className="flex flex-col">
      <Link
        href={`/problems/${pick.problemId}`}
        className={`flex flex-col gap-1.5 px-5 pt-4 pb-2 hover:bg-surface-hover ${pick.done ? "text-text-muted" : ""}`}
      >
        <span className="flex items-start justify-between gap-3">
          <span className="min-w-0 break-words">
            <span className="font-mono text-sm text-text-muted">{pick.problemId}</span>{" "}
            <span className="font-semibold">{pick.name}</span>
          </span>
          {pick.rating === null ? null : <RatingChip rating={pick.rating} />}
        </span>
        <span className="text-sm text-text-muted">
          {pick.kind === "stretch" ? (
            <span className="mr-1.5 text-xs font-semibold tracking-[0.06em] text-accent uppercase">Stretch</span>
          ) : null}
          {pick.reason}
        </span>
      </Link>
      <div className="px-5 pt-1 pb-3">
        {pick.done ? (
          <VerdictChip verdict="ok" label="Solved" />
        ) : (
          <PickActions slot={pick.slot} problemId={pick.problemId} mode="shown" {...actions} />
        )}
      </div>
    </div>
  );
}

function HiddenPick({ pick, actions }: { pick: TodayPick; actions: PicksCardProps["actions"] }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3 text-text-muted">
      <span>
        <span className="font-mono text-sm">{pick.problemId}</span> hidden for today
      </span>
      <PickActions slot={pick.slot} problemId={pick.problemId} mode="hidden" {...actions} />
    </div>
  );
}

/** Holds the card's place while the picks load (Doherty: never a blank page). */
export function PicksSkeleton() {
  return (
    <Card title="Today's picks">
      <div aria-hidden="true" className="flex flex-col">
        {["w-48", "w-40", "w-56", "w-44"].map((width) => (
          <div key={width} className="flex flex-col gap-2.5 border-b border-border-subtle px-5 py-4 last:border-b-0">
            <span className={`h-3.5 ${width} ${BAR}`} />
            <span className={`h-3 w-3/4 ${BAR}`} />
          </div>
        ))}
      </div>
    </Card>
  );
}
