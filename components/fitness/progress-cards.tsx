import Link from "next/link";
import { Card } from "@/components/ui/card";
import { formatShortDay } from "@/lib/date";
import { formatChange, formatE1rm, formatSet, formatSetShort, formatThousands } from "@/lib/fitness/format";
import type { DatedSet, Session, Workout } from "@/lib/fitness/model";
import { volumeKg, type LiftPoint, type LiftSummary } from "@/lib/fitness/progress";
import { LiftCharts } from "./lift-charts";

/** Nothing logged yet: what Progress will show. */
export function EmptyProgress() {
  return (
    <Card title="Lifts">
      <p className="px-5 py-5 text-text-soft">
        Nothing logged yet. After your first workout, each lift shows its best set, estimated 1RM and volume here.{" "}
        <Link href="/fitness" className="font-medium text-text underline underline-offset-2">
          Log today&rsquo;s workout
        </Link>
        .
      </p>
    </Card>
  );
}

/** "+2.5 kg in 4 weeks" in ok, "−2.5 kg in 4 weeks" in bad: the sign and the words carry it, not the colour alone. */
function Change({ kg }: { kg: number | null }) {
  if (kg === null) return null;
  const tone = Math.round(kg * 10) === 0 ? "text-text-muted" : kg > 0 ? "text-ok" : "text-bad";
  return <span className={`font-mono text-xs whitespace-nowrap ${tone}`}>{formatChange(kg)} in 4 weeks</span>;
}

/** Every lift you've logged, the latest first; each opens its progress. */
export function LiftsCard({ lifts, chosen }: { lifts: readonly LiftSummary[]; chosen: string | null }) {
  return (
    <Card title="Lifts" meta={lifts.length === 1 ? "1 lift" : `${lifts.length} lifts`}>
      <ul className="divide-y divide-border-subtle">
        {lifts.map((lift) => (
          <li key={lift.exercise.id}>
            <Link
              href={`/fitness/progress?lift=${lift.exercise.id}`}
              aria-current={lift.exercise.id === chosen ? "true" : undefined}
              className={`flex flex-wrap items-baseline gap-x-4 gap-y-1 px-5 py-3.5 hover:bg-surface-hover ${lift.exercise.id === chosen ? "bg-surface-active" : ""}`}
            >
              <span className="min-w-0 flex-1 basis-56">
                <span className="font-semibold">{lift.exercise.name}</span>
                {lift.exercise.archivedAt !== null ? <span className="text-text-muted"> · archived</span> : null}
                <span className="block text-xs text-text-muted">
                  Best {formatSet(lift.best)}
                  {lift.bestE1rm === null ? "" : ` · estimated 1RM ${formatE1rm(lift.bestE1rm)} kg`} · last {formatShortDay(lift.lastDay)}
                </span>
              </span>
              <Change kg={lift.change} />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

interface LiftDetailProps {
  lift: LiftSummary;
  points: readonly LiftPoint[];
  sets: readonly DatedSet[];
}

/** One lift: the two charts, then every session of it, newest first (the charts' table view). */
export function LiftDetail({ lift, points, sets }: LiftDetailProps) {
  const byDay = new Map<string, DatedSet[]>();
  for (const set of sets) byDay.set(set.day, [...(byDay.get(set.day) ?? []), set]);
  const sessions = points.toReversed();
  return (
    <Card title={lift.exercise.name} meta={`${lift.days} ${lift.days === 1 ? "session" : "sessions"}`}>
      <div className="flex flex-col gap-4 px-5 py-4">
        <p className="text-text-soft">
          Best {formatSet(lift.best)} on {formatShortDay(lift.best.day)}
          {lift.bestE1rm === null ? "" : `, an estimated 1RM of ${formatE1rm(lift.bestE1rm)} kg`}. <Change kg={lift.change} />
        </p>
        <LiftCharts name={lift.exercise.name} points={points} />
        <p className="text-xs text-text-muted">Estimated with Epley&rsquo;s formula, weight × (1 + reps / 30), from sets of 1 to 12 reps.</p>
      </div>
      <ol aria-label={`${lift.exercise.name}: every session`} className="divide-y divide-border-subtle border-t border-border">
        {sessions.map((point) => {
          const daySets = (byDay.get(point.day) ?? []).toSorted((a, b) => a.setNumber - b.setNumber);
          return (
            <li key={point.day} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-5 py-3">
              <span className="w-24 font-mono text-xs text-text-muted">{formatShortDay(point.day)}</span>
              <span className="min-w-0 flex-1 basis-40 font-mono">{daySets.map(formatSetShort).join(" · ")}</span>
              <span className="text-xs text-text-muted">
                {point.bestE1rm === null ? "no estimate" : `1RM ${formatE1rm(point.bestE1rm)} kg`} · {formatThousands(point.volumeKg)} kg
              </span>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

const STATUS_WORDS: Readonly<Record<Session["status"], string>> = { open: "Not finished", done: "Done", skipped: "Skipped" };

/** The last workouts, newest first: the day, the workout, how it went. */
export function RecentWorkouts({ sessions, workouts }: { sessions: readonly Session[]; workouts: readonly Workout[] }) {
  if (sessions.length === 0) return null;
  const names = new Map(workouts.map((workout) => [workout.id, workout.name]));
  return (
    <Card title="Recent workouts">
      <ul className="divide-y divide-border-subtle">
        {sessions.map((session) => {
          const volume = volumeKg(session.sets);
          return (
            <li key={session.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-5 py-3">
              <span className="w-24 font-mono text-xs text-text-muted">{formatShortDay(session.day)}</span>
              <span className="min-w-0 flex-1 font-medium">{names.get(session.workoutId) ?? "Workout"}</span>
              <span className="text-xs text-text-muted">
                {STATUS_WORDS[session.status]}
                {session.sets.length > 0 ? ` · ${session.sets.length} ${session.sets.length === 1 ? "set" : "sets"}` : ""}
                {volume > 0 ? ` · ${formatThousands(volume)} kg` : ""}
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
