import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { DraftsList, DraftsSkeleton } from "@/components/problems/drafts-list";
import { OpenProblem } from "@/components/problems/open-problem";
import { Card } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { loadRecentDrafts } from "@/lib/workspace/load";

export const metadata: Metadata = { title: "Problems" };

/**
 * The way into the workspace: open a problem by id or link, or pick up a
 * draft. The full problem browser arrives in milestone 8 (docs/SPEC.md).
 */
export default function ProblemsPage() {
  return (
    <>
      <PageHeader title="Problems" meta="Codeforces" />
      <Card title="Open a problem">
        <OpenProblem />
      </Card>
      <Card title="Your drafts" meta="Newest first">
        <Suspense fallback={<DraftsSkeleton />}>
          <DraftsSection />
        </Suspense>
      </Card>
    </>
  );
}

async function readDrafts() {
  const load = await loadRecentDrafts(await createClient());
  // Read after createClient(), so the clock is read in a real request, never while prerendering.
  return { load, now: Date.now() };
}

async function DraftsSection() {
  const { load, now } = await readDrafts();
  return <DraftsList load={load} now={now} />;
}
