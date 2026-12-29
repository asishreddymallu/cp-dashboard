import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { LoadError } from "@/components/contests/contest-list";
import { LiveContest } from "@/components/contests/live-contest";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { assembleView } from "@/lib/contests/live";
import { friendsFrom } from "@/lib/contests/standings";
import { createSupabaseContestStore } from "@/lib/contests/store";
import { readCodeforcesAuth, readFriendHandles } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Contest" };

const CONTEST_ID = /^\d{1,6}$/;

/**
 * A round's contest view. The page renders what the database holds (read
 * with the session, so RLS applies); the view then follows the round itself.
 */
export default function ContestPage({ params }: PageProps<"/contests/[contestId]">) {
  return (
    <Suspense fallback={<PageHeader title="Contest" meta="Codeforces" />}>
      <Contest params={params} />
    </Suspense>
  );
}

/** The round's view from the database, and the clock it was read at; null for a round it doesn't have. */
async function readView(contestId: string) {
  const store = createSupabaseContestStore(await createClient());
  // Read after createClient(), so the clock is read in a real request, never while prerendering.
  const now = Date.now();
  const from = friendsFrom({ keyed: readCodeforcesAuth() !== null, envHandles: readFriendHandles() });
  try {
    return { view: await assembleView(store, contestId, from), now, error: null };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[contests] reading round ${contestId} failed:`, message);
    return { view: null, now, error: `Couldn't read the round: ${message}` };
  }
}

async function Contest({ params }: Pick<PageProps<"/contests/[contestId]">, "params">) {
  const { contestId } = await params;
  if (!CONTEST_ID.test(contestId)) notFound();
  const { view, now, error } = await readView(contestId);
  if (error !== null) {
    return (
      <>
        <PageHeader title="Contest" meta="Codeforces" />
        <Card title="The round">
          <LoadError error={error} />
        </Card>
      </>
    );
  }
  if (view === null) notFound();
  return (
    <>
      <PageHeader title={view.name} meta="Contest" />
      <LiveContest initial={view} serverNow={now} />
    </>
  );
}
