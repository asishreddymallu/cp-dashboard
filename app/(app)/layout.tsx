import type { ReactNode } from "react";
import { Suspense } from "react";
import { Sidebar } from "@/components/sidebar";
import { requireOwner } from "@/lib/auth/session";
import { signOut } from "./actions";

interface AppLayoutProps {
  children: ReactNode;
}

/**
 * Shell for every signed-in page. The proxy is the gate; the account block
 * re-verifies the owner and streams in behind Suspense, so the sidebar and
 * page content are never held up by the session read.
 */
export default function AppLayout({ children }: AppLayoutProps) {
  return (
    <div className="flex min-h-dvh">
      <Sidebar
        footer={
          <Suspense fallback={<div className="h-12" aria-hidden />}>
            <Account />
          </Suspense>
        }
      />
      <main className="flex-1 px-8 py-6">{children}</main>
    </div>
  );
}

async function Account() {
  const { githubLogin } = await requireOwner();

  return (
    <div className="space-y-2 px-3">
      <p className="truncate font-mono text-xs text-neutral-400">{githubLogin ?? "owner"}</p>
      <form action={signOut}>
        <button
          type="submit"
          className="text-sm text-neutral-300 hover:text-neutral-100 focus-visible:outline-2 focus-visible:outline-neutral-300"
        >
          Sign out
        </button>
      </form>
    </div>
  );
}
