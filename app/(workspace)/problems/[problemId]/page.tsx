import "katex/dist/katex.min.css";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ProblemHeading } from "@/components/workspace/problem-heading";
import { StatementPane } from "@/components/workspace/statement-pane";
import { SubmissionsList } from "@/components/workspace/submissions-list";
import { Workspace } from "@/components/workspace/workspace";
import { WorkspaceSkeleton, WorkspaceUnavailable } from "@/components/workspace/workspace-states";
import { PROBLEM_ID, problemFromUrl, problemPageUrl } from "@/lib/codeforces/problem-id";
import { createClient } from "@/lib/supabase/server";
import { loadRunningRound } from "@/lib/contests/load";
import { loadWorkspace } from "@/lib/workspace/load";
import { saveDraft, saveTemplate } from "./actions";

interface WorkspacePageProps {
  params: Promise<{ problemId: string }>;
}

export async function generateMetadata({ params }: WorkspacePageProps): Promise<Metadata> {
  const problemId = (await params).problemId.toUpperCase();
  return { title: PROBLEM_ID.test(problemId) ? problemId : "Problem" };
}

/**
 * The workspace for one Codeforces problem. It has no sidebar: the
 * (workspace) group keeps it out of the app shell, so the statement and
 * editor get the whole screen, as in the mockup.
 */
export default function WorkspacePage({ params }: WorkspacePageProps) {
  return (
    <Suspense fallback={<WorkspaceSkeleton />}>
      <ProblemWorkspace params={params} />
    </Suspense>
  );
}

async function ProblemWorkspace({ params }: WorkspacePageProps) {
  const { problemId: asTyped } = await params;
  const problemId = asTyped.toUpperCase();
  if (!PROBLEM_ID.test(problemId)) notFound();
  if (problemId !== asTyped) redirect(`/problems/${problemId}`);

  const supabase = await createClient();
  const [load, round] = await Promise.all([loadWorkspace(supabase, problemId), readRound(supabase, problemId)]);
  if (!load.ok) return <WorkspaceUnavailable problemId={problemId} error={load.error} />;

  const { problem, statement, drafts, templates, submissions, inUpsolveQueue } = load.data;
  // Links from the database are used only when they point at a Codeforces problem.
  const codeforcesUrl =
    [problem?.url, statement?.sourceUrl].find((url) => url !== undefined && problemFromUrl(url) !== null) ??
    problemPageUrl(problemId);

  return (
    <Workspace
      problemId={problemId}
      heading={
        <ProblemHeading
          problemId={problemId}
          problem={problem}
          statement={statement}
          inUpsolveQueue={inUpsolveQueue}
          round={round}
        />
      }
      statement={<StatementPane statement={statement} codeforcesUrl={codeforcesUrl} />}
      submissions={<SubmissionsList problemId={problemId} submissions={submissions} />}
      samples={statement?.samples ?? []}
      timeLimitMs={statement?.timeLimitMs ?? null}
      drafts={drafts}
      templates={templates}
      actions={{ saveDraft, saveTemplate }}
    />
  );
}

/** The problem's round while it runs, for the time left in the heading, with the clock it was read at. */
async function readRound(supabase: Awaited<ReturnType<typeof createClient>>, problemId: string) {
  const contestId = /^\d+/.exec(problemId)?.[0];
  // Read once the request has started (createClient() waits for it), never while prerendering.
  const serverNow = Date.now();
  const round = contestId ? await loadRunningRound(supabase, contestId, serverNow) : null;
  return round ? { round, serverNow } : null;
}
