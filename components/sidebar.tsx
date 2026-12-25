"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

const NAV_ITEMS = [
  { href: "/today", label: "Today" },
  { href: "/problems", label: "Problems" },
  { href: "/contests", label: "Contests" },
  { href: "/analytics", label: "Analytics" },
] as const;

interface SidebarProps {
  /** Rendered under the nav, e.g. the signed-in account and sign-out button. */
  footer: ReactNode;
}

export function Sidebar({ footer }: SidebarProps) {
  const pathname = usePathname();

  return (
    <aside className="flex w-56 shrink-0 flex-col border-r border-neutral-800 py-4">
      <p className="px-6 pb-4 text-sm font-semibold">CP Dashboard</p>
      <nav aria-label="Main" className="flex-1 px-3">
        <ul className="space-y-1">
          {NAV_ITEMS.map(({ href, label }) => {
            const isActive = pathname === href || pathname.startsWith(`${href}/`);
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={isActive ? "page" : undefined}
                  className={`block rounded-md px-3 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-neutral-300 ${
                    isActive
                      ? "bg-neutral-800 text-neutral-100"
                      : "text-neutral-400 hover:bg-neutral-900 hover:text-neutral-100"
                  }`}
                >
                  {label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="border-t border-neutral-800 pt-4">{footer}</div>
    </aside>
  );
}
