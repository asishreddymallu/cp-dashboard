import { VerdictChip } from "@/components/ui/verdict-chip";
import { submissionUrl } from "@/lib/codeforces/problem-id";
import { formatIstDateTime } from "@/lib/date";
import { submissionVerdict } from "@/lib/workspace/format";
import type { WorkspaceSubmission } from "@/lib/workspace/load";

interface SubmissionsListProps {
  problemId: string;
  submissions: readonly WorkspaceSubmission[];
}

/**
 * Your Codeforces submissions to the problem, newest first: the synced ones,
 * and those the verdict watch saved. Each time links to its submission, and
 * an Accepted says where its code is on GitHub.
 */
export function SubmissionsList({ problemId, submissions }: SubmissionsListProps) {
  if (submissions.length === 0) {
    return (
      <p className="text-text-muted">
        No submissions to this problem yet. Submit from here and the verdict shows below the tests; ones made on
        Codeforces itself arrive with the next sync.
      </p>
    );
  }

  return (
    <ul aria-label="Your submissions" className="flex flex-col">
      {submissions.map((submission) => {
        const { tone, label } = submissionVerdict(submission.verdict, submission.passedTestCount);
        const when = formatIstDateTime(Date.parse(submission.submittedAt));
        return (
          <li
            key={submission.id}
            className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-border-subtle py-2.5 first:pt-0 last:border-b-0 last:pb-0"
          >
            <VerdictChip verdict={tone} label={label} timeMs={submission.timeMs ?? undefined} />
            <span className="text-meta text-text-muted">{submission.language}</span>
            {submission.memoryKb === null ? null : (
              <span className="font-mono text-meta text-text-muted">{submission.memoryKb} KB</span>
            )}
            {submission.verdict === "OK" ? <SolutionCell solution={submission.solution} /> : null}
            <a
              href={submissionUrl(problemId, submission.id)}
              target="_blank"
              rel="noopener noreferrer"
              className="text-meta whitespace-nowrap text-text-muted hover:text-accent sm:ml-auto"
            >
              <time dateTime={submission.submittedAt}>{when}</time>
              <span aria-hidden="true"> ↗</span>
              <span className="sr-only">, submission {submission.id} on Codeforces (opens in a new tab)</span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Where an Accepted's code is: its commit in the solutions repo, still on its
 * way, or nowhere, since only Submit in the workspace sends code. A skipped
 * solution (a later Accepted is saved instead) shows nothing.
 */
function SolutionCell({ solution }: { solution: WorkspaceSubmission["solution"] }) {
  if (solution === null) {
    return (
      <span className="text-meta text-text-muted">
        <span aria-hidden="true">—</span>
        <span className="sr-only">No code saved: it wasn&apos;t submitted from the dashboard</span>
      </span>
    );
  }
  // Links from the database are used only when they lead to GitHub.
  if (solution.status === "committed" && solution.url?.startsWith("https://github.com/")) {
    return (
      <a
        href={solution.url}
        target="_blank"
        rel="noopener noreferrer"
        className="text-meta whitespace-nowrap text-text-muted hover:text-accent"
      >
        GitHub<span aria-hidden="true"> ↗</span>
        <span className="sr-only">, its code in your solutions repo (opens in a new tab)</span>
      </a>
    );
  }
  if (solution.status === "pending") return <span className="text-meta text-text-muted">Not on GitHub yet</span>;
  return null;
}
