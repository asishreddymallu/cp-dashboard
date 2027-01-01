"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/exams", label: "Exams" },
  { href: "/exams/marks", label: "Marks" },
  { href: "/exams/cgpa", label: "CGPA" },
] as const;

/** Exams, Marks and CGPA: the Exams module's three pages, the current one marked. */
export function ExamTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="Exams and grades" className="flex gap-1 border-b border-border">
      {TABS.map((tab) => {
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
