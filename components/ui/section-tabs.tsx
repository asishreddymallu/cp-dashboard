"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";

export interface SectionTab {
  href: string;
  label: string;
}

interface SectionTabsProps {
  /** What the tabs are, for screen readers: "Exams and grades". */
  label: string;
  tabs: readonly SectionTab[];
}

/**
 * A module's pages as tabs under its heading (docs/DESIGN.md: Exams): links
 * with a 2 px accent underline on the current one, marked aria-current.
 * Above a page with a dynamic segment (/spending/<month>) the path isn't
 * known while the shell is prerendered, so the tabs show unmarked until it
 * is, as the sidebar's links do.
 */
export function SectionTabs({ label, tabs }: SectionTabsProps) {
  return (
    <Suspense fallback={<TabLinks label={label} tabs={tabs} pathname={null} />}>
      <CurrentTabLinks label={label} tabs={tabs} />
    </Suspense>
  );
}

function CurrentTabLinks({ label, tabs }: SectionTabsProps) {
  return <TabLinks label={label} tabs={tabs} pathname={usePathname()} />;
}

function TabLinks({ label, tabs, pathname }: SectionTabsProps & { pathname: string | null }) {
  return (
    <nav aria-label={label} className="flex gap-1 border-b border-border">
      {tabs.map((tab) => {
        const current = pathname === tab.href;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={current ? "page" : undefined}
            className={`-mb-px rounded-t-control border-b-2 px-3 py-2 font-medium ${
              current ? "border-accent text-text" : "border-transparent text-text-muted hover:text-text"
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
