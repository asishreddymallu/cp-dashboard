import { Card } from "@/components/ui/card";
import { CheckIcon } from "@/components/ui/icons";
import { LoadError } from "@/components/ui/load-error";
import { contestTimeLine } from "@/lib/planner/contests";
import type { PlannerContestsLoad } from "@/lib/planner/contests-load";
import { ContestDecisionButton, ContestTypeToggle, type ContestAction } from "./contest-setting-buttons";

interface ContestSettingsCardProps {
  load: PlannerContestsLoad;
  now: number;
  setType: ContestAction;
  decide: ContestAction;
}

const TITLE = "Codeforces contests";
const META = "In Tasks, Due soon and the Kernel calendar";

/**
 * Which Codeforces rounds are in the Planner: the types on by default, then
 * each upcoming round with why it's in or out and its one choice.
 */
export function ContestSettingsCard({ load, now, setType, decide }: ContestSettingsCardProps) {
  if (!load.ok) {
    return (
      <Card title={TITLE} meta={META}>
        <LoadError error={`Couldn't read the contests: ${load.error}`} />
      </Card>
    );
  }
  return (
    <Card title={TITLE} meta={META}>
      <div className="flex flex-col gap-3 px-5 py-4">
        <p className="text-pretty text-text-muted">
          Rounds of these types are in unless you skip them; a round you&apos;re registered for is in whatever its type.
        </p>
        <div role="group" aria-label="Types of round in the Planner" className="flex flex-wrap gap-2">
          {load.types.map((type) => (
            <ContestTypeToggle key={type.roundType} roundType={type.roundType} included={type.included} setType={setType} />
          ))}
        </div>
      </div>
      {load.contests.length === 0 ? (
        <p className="border-t border-border px-5 py-4 text-pretty text-text-muted">
          No upcoming rounds yet: the Codeforces sync brings them in every hour.
        </p>
      ) : (
        <ul className="divide-y divide-border-subtle border-t border-border">
          {load.contests.map((contest) => (
            <li key={contest.contestId} className="flex flex-col gap-2 px-5 py-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h3 className="font-medium">{contest.name}</h3>
                <span className="text-text-muted">{contestTimeLine(contest, now)}</span>
              </div>
              <p className={`flex items-start gap-2 text-pretty ${contest.inPlanner ? "" : "text-text-muted"}`}>
                {contest.inPlanner ? <CheckIcon className="mt-0.75 shrink-0 text-ok" /> : null}
                {contest.inPlanner ? "In the Planner: " : "Not in the Planner: "}
                {contest.reason}
              </p>
              <ContestDecisionButton contest={contest} decide={decide} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
