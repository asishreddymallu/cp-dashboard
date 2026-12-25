import type { ReactNode } from "react";
import { Suspense } from "react";
import { Sidebar } from "@/components/sidebar";
import { requireOwner } from "@/lib/auth/session";
import { signOut } from "./actions";

interface AppLayoutProps {
  children: ReactNode;
}

/**
 * Shell for every signed-in page. The proxy is the gate; the account row
 * re-verifies the owner and streams in behind Suspense, so the sidebar and
 * page content are never held up by the session read.
 */
export default function AppLayout({ children }: AppLayoutProps) {
  return (
    <div className="flex min-h-svh flex-col md:flex-row">
      <Sidebar
        footer={
          <Suspense fallback={<AccountSkeleton />}>
            <Account />
          </Suspense>
        }
      />
      <main className="flex max-w-page min-w-0 flex-1 flex-col gap-6 px-5 pt-6 pb-10 md:px-10 md:pt-8 md:pb-12">
        {children}
      </main>
    </div>
  );
}

async function Account() {
  const { githubLogin } = await requireOwner();

  return (
    <div className="flex items-center justify-between gap-3">
      <span className="min-w-0 truncate font-mono text-xs text-text-muted">
        {githubLogin ?? "owner"}
      </span>
      <form action={signOut}>
        {/* Padding widens the hit area; the negative margin keeps the text aligned. */}
        <button type="submit" className="-mr-1 px-1 py-0.5 text-xs text-text-muted hover:text-text">
          Sign out
        </button>
      </form>
    </div>
  );
}

/** Holds the account row's place while the session check streams in. */
function AccountSkeleton() {
  return (
    <div aria-hidden className="flex h-4 items-center">
      <span className="h-3 w-28 rounded-kbd bg-surface-active motion-safe:animate-pulse" />
    </div>
  );
}
