import Link from "next/link";
import { RatingChip } from "@/components/ui/rating-chip";
import { VerdictChip } from "@/components/ui/verdict-chip";
import { formatSolved, visibleTags } from "@/lib/problems/format";
import type { ProblemRow } from "@/lib/problems/load";

/**
 * The browser's list: each problem is one link into the workspace, with its
 * id, name, the first few tags and how many people solved it, its rating
 * chip, and your status in words (never colour alone).
 */
export function ProblemRows({ rows }: { rows: readonly ProblemRow[] }) {
  return (
    <ul>
      {rows.map((row) => (
        <li key={row.problemId} className="border-b border-border-subtle last:border-b-0">
          <Link
            href={`/problems/${row.problemId}`}
            className="flex items-start gap-3 px-5 py-3 hover:bg-surface-hover sm:gap-3.5"
          >
            <span className="w-16 shrink-0 pt-0.5 font-mono text-sm text-text-muted">{row.problemId}</span>
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="font-medium break-words">{row.name}</span>
              <span className="text-meta text-text-muted">{details(row)}</span>
            </span>
            <span className="flex shrink-0 flex-col items-end gap-1.5">
              {row.rating === null ? <span className="text-meta text-text-muted">unrated</span> : <RatingChip rating={row.rating} />}
              <Status status={row.status} />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** "dp · greedy · +2 · 4.1k solved": the first four tags, how many more, and the solve count. */
function details(row: ProblemRow): string {
  const { shown, more } = visibleTags(row.tags);
  return [
    shown.length === 0 ? "no tags" : shown.join(" · "),
    more > 0 ? `+${more}` : null,
    row.solvedCount === null ? null : `${formatSolved(row.solvedCount)} solved`,
  ]
    .filter((part): part is string => part !== null)
    .join(" · ");
}

function Status({ status }: { status: ProblemRow["status"] }) {
  if (status === "solved") return <VerdictChip verdict="ok" label="Solved" />;
  if (status === "tried") return <VerdictChip verdict="neutral" label="Tried" />;
  return <span className="text-meta text-text-muted">Not tried</span>;
}
