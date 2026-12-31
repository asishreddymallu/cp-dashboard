import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { DraftsList, DraftsSkeleton } from "@/components/problems/drafts-list";
import { OpenProblem } from "@/components/problems/open-problem";
import { BrowserSkeleton, ProblemBrowser } from "@/components/problems/problem-browser";
import { Card } from "@/components/ui/card";
import { parseBrowse } from "@/lib/problems/filters";
import { loadBrowse, loadTagOptions } from "@/lib/problems/load";
import { loadCurrentRating } from "@/lib/rating/current";
import { createClient } from "@/lib/supabase/server";
import { loadRecentDrafts } from "@/lib/workspace/load";

export const metadata: Metadata = { title: "Problems" };

/**
 * The way into the workspace: open a problem by id or link, pick up a draft,
 * or browse the whole problemset. The browser's filters live in the URL.
 */
export default function ProblemsPage({ searchParams }: PageProps<"/problems">) {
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
      <Suspense fallback={<BrowserSkeleton />}>
        <Browser searchParams={searchParams} />
      </Suspense>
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

/**
 * The browser for the URL it's opened with. With no filter in it, your level's
 * defaults apply, which needs your rating; the tags the form offers also
 * keep tags in a URL to the ones the problemset has.
 */
async function Browser({ searchParams }: Pick<PageProps<"/problems">, "searchParams">) {
  const params = await searchParams;
  const supabase = await createClient();
  const [rating, tags] = await Promise.all([loadCurrentRating(supabase), loadTagOptions(supabase)]);
  const options = tags.ok ? tags.tags : null;
  const view = parseBrowse(params, rating, options === null ? null : options.map(({ tag }) => tag));
  return <ProblemBrowser view={view} load={await loadBrowse(supabase, view.filters)} tags={options} />;
}
