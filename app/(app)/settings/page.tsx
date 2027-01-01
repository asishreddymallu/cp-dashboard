import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Suspense } from "react";
import { GoogleSteps } from "@/components/google/google-steps";
import { PendingNotice, StepNotice } from "@/components/google/google-notices";
import { TrialActions } from "@/components/google/trial-actions";
import { TrialResults } from "@/components/google/trial-results";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { WarnIcon } from "@/components/ui/icons";
import { LoadError } from "@/components/ui/load-error";
import { formatIstDateTime } from "@/lib/date";
import { readStatus, type GoogleStatus } from "@/lib/google/connection";
import { readNotice } from "@/lib/google/notice";
import { PENDING_COOKIE, pendingFromCookie } from "@/lib/google/oauth";
import { googleDeps } from "@/lib/google/server";
import { connectGoogle, disconnectGoogle, runGoogleTrial } from "../google-actions";

export const metadata: Metadata = { title: "Planner settings" };

/** The Workspace domain the trial is for. */
const IITH = "iith.ac.in";

/**
 * Planner settings: for now, the Google trial (part 3, phase 0), which finds
 * out what IITH's Google account lets Kernel do before anything is built on it.
 */
export default function SettingsPage({ searchParams }: PageProps<"/settings">) {
  return (
    <>
      <PageHeader title="Planner settings" meta="Planner" />
      <Suspense fallback={<GoogleSkeleton />}>
        <Google searchParams={searchParams} />
      </Suspense>
    </>
  );
}

/** The clock, read outside rendering. */
function readNow(): number {
  return Date.now();
}

async function Google({ searchParams }: { searchParams: PageProps<"/settings">["searchParams"] }) {
  // The request first: the build's prerender stops here, before the server's secrets are needed.
  const [params, jar] = await Promise.all([searchParams, cookies()]);
  const status = await readStatus(googleDeps());
  const notice = readNotice(params);
  const pending = pendingFromCookie(jar.get(PENDING_COOKIE)?.value, readNow());
  const off = status.problem !== null;
  const connection = status.connection;

  return (
    <>
      <Card title="Google" meta="Trial: what IITH's Google account allows">
        <div className="flex flex-col gap-3 px-5 py-4">
          {notice ? <StepNotice notice={notice} /> : null}
          {pending && !notice ? <PendingNotice step={pending.step} /> : null}
          {status.problem ? (
            <p className="flex items-start gap-2 text-pretty">
              <WarnIcon className="mt-0.75 shrink-0 text-warn" />
              Google isn&apos;t set up here: {status.problem}.
            </p>
          ) : null}
          <Account status={status} />
        </div>
        {status.error ? <LoadError error={status.error} /> : null}
        <GoogleSteps allowed={connection?.allowed ?? null} off={off} connect={connectGoogle} />
        <TrialActions connected={connection !== null} off={off} run={runGoogleTrial} disconnect={disconnectGoogle} />
      </Card>
      {connection ? (
        <Card title="Last trial" meta={connection.lastTrialAt ? `Ran ${formatIstDateTime(Date.parse(connection.lastTrialAt))}` : undefined}>
          {connection.checks ? (
            <TrialResults checks={connection.checks} />
          ) : (
            <p className="px-5 py-4 text-pretty text-text-muted">
              No trial yet. Allow the steps you want to try, then press Run trial.
            </p>
          )}
        </Card>
      ) : null}
    </>
  );
}

/** Which Google account is connected, and a warning when it isn't IITH's. */
function Account({ status }: { status: GoogleStatus }) {
  const connection = status.connection;
  if (!connection) {
    return (
      <p className="text-pretty text-text-muted">
        Not connected. Kernel asks Google for each step on its own, so a step IITH blocks doesn&apos;t hide the others.
        Nothing is synced: the trial only reports what works.
      </p>
    );
  }
  return (
    <>
      <p className="text-pretty">
        Connected as <span className="font-medium">{connection.email}</span>
        {connection.hostedDomain ? ` · ${connection.hostedDomain}` : " · a personal Google account"}
        <span className="text-text-muted"> · since {formatIstDateTime(Date.parse(connection.connectedAt))}</span>
      </p>
      {connection.hostedDomain !== IITH ? (
        <p className="flex items-start gap-2 text-pretty">
          <WarnIcon className="mt-0.75 shrink-0 text-warn" />
          This isn&apos;t an IITH account, so the trial answers for it, not for IITH. Disconnect, then connect with
          your IITH account.
        </p>
      ) : null}
    </>
  );
}

function GoogleSkeleton() {
  return (
    <Card title="Google">
      <ul aria-hidden className="divide-y divide-border-subtle">
        {[0, 1, 2, 3].map((row) => (
          <li key={row} className="flex items-center justify-between gap-4 px-5 py-4">
            <span className="h-4 w-56 rounded-kbd bg-surface-active motion-safe:animate-pulse" />
            <span className="h-8 w-20 rounded-control bg-surface-active motion-safe:animate-pulse" />
          </li>
        ))}
      </ul>
    </Card>
  );
}
