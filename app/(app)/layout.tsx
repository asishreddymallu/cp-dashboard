import type { ReactNode } from "react";
import { Suspense } from "react";
import { MoneyEntry } from "@/components/money/money-entry";
import { QuickAdd } from "@/components/planner/quick-add";
import { Sidebar } from "@/components/sidebar";
import { requireOwner } from "@/lib/auth/session";
import { signOut } from "./actions";
import { saveTrade, searchSymbols, tradeEntryData } from "./invest-actions";
import { logSpends, moneyEntryData, saveAllowance, saveCredit, saveLoanMove } from "./money-actions";
import { quickAddCourses, saveCourse, saveTask } from "./planner-actions";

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
      {/* Planner quick add: q or an Add button opens it on any page with the sidebar. */}
      <QuickAdd save={saveTask} readCourses={quickAddCourses} saveCourse={saveCourse} />
      {/* Money quick entry: m or a Log button opens it, as q opens quick add. */}
      <MoneyEntry
        readData={moneyEntryData}
        actions={{ logSpends, saveCredit, saveAllowance, saveLoanMove }}
        trade={{ readData: tradeEntryData, search: searchSymbols, save: saveTrade }}
      />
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
      {/* flex, so the row is exactly the button's height: no inline line box. */}
      <form action={signOut} className="flex">
        {/*
         * The button looks like small text, but its ::before overlay makes the
         * tap target 44 px tall at phone width (28 px from md, where the Ctrl K
         * hint sits 6 px below) without changing the row's 20 px height.
         */}
        <button
          type="submit"
          className="relative -mr-1 px-1 py-0.5 text-xs text-text-muted before:absolute before:-inset-x-2 before:-inset-y-3 hover:text-text md:before:-inset-y-1"
        >
          Sign out
        </button>
      </form>
    </div>
  );
}

/**
 * Holds the account row's place while the session check streams in. It is
 * 20 px tall, like the real row (the Sign out button), so nothing shifts.
 */
function AccountSkeleton() {
  return (
    <div aria-hidden className="flex h-5 items-center">
      <span className="h-3 w-28 rounded-kbd bg-surface-active motion-safe:animate-pulse" />
    </div>
  );
}
