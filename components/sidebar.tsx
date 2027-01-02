"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { LogoMark } from "@/components/logo-mark";
import { HOME_PATH } from "@/lib/auth/access";
import { isActivePath } from "@/lib/nav";

/** Kernel's modules, each a labelled group of links: Practice, the Planner, Fitness and Food, then Money. */
const NAV_SECTIONS = [
  {
    id: "nav-practice",
    label: "Practice",
    items: [
      { href: "/today", label: "Today" },
      { href: "/problems", label: "Problems" },
      { href: "/contests", label: "Contests" },
      { href: "/analytics", label: "Analytics" },
    ],
  },
  {
    id: "nav-planner",
    label: "Planner",
    items: [
      { href: "/tasks", label: "Tasks" },
      { href: "/courses", label: "Courses" },
      { href: "/exams", label: "Exams" },
      { href: "/settings", label: "Settings" },
    ],
  },
  {
    id: "nav-fitness-food",
    label: "Fitness and Food",
    items: [
      { href: "/fitness", label: "Fitness" },
      { href: "/food", label: "Food" },
    ],
  },
  {
    id: "nav-money",
    label: "Money",
    items: [
      { href: "/spending", label: "Spending" },
      { href: "/investments", label: "Investments" },
      { href: "/family-loan", label: "Family loan" },
    ],
  },
] as const;

interface SidebarProps {
  /** The signed-in account and its sign-out button, at the bottom. */
  footer: ReactNode;
}

/**
 * The app's navigation. From 768 px it is a 232 px column on the left; at
 * phone width it stacks above the content: logo, nav as a wrapping row, then
 * the account.
 */
export function Sidebar({ footer }: SidebarProps) {
  return (
    <aside className="flex flex-col gap-3 border-b border-border px-5 py-4 md:sticky md:top-0 md:h-svh md:w-58 md:shrink-0 md:gap-1 md:overflow-y-auto md:border-r md:border-b-0 md:px-4 md:py-6">
      <Link
        href={HOME_PATH}
        className="flex items-center gap-2.5 self-start rounded-control md:mb-6 md:px-3"
      >
        <LogoMark />
        <span className="text-[15px] font-semibold">Kernel</span>
      </Link>

      <nav aria-label="Main">
        {/*
         * Under a page with a dynamic segment (/contests/<id>) the path isn't
         * known while the shell is prerendered: the links show unmarked until
         * it is, and the rest of the sidebar never waits.
         */}
        <Suspense fallback={<NavSections pathname={null} />}>
          <CurrentNavSections />
        </Suspense>
      </nav>

      <div className="flex flex-col gap-1.5 border-t border-border pt-3 md:mt-auto md:p-3">
        {footer}
        {/* No keyboard on a phone, so the shortcut hint only shows from md up. */}
        <p className="hidden items-center gap-1.5 text-xs text-text-muted md:flex">
          <kbd className="rounded-kbd border border-border-strong px-1.5 py-px font-mono">
            Ctrl K
          </kbd>{" "}
          command palette
        </p>
      </div>
    </aside>
  );
}

function CurrentNavSections() {
  return <NavSections pathname={usePathname()} />;
}

/**
 * Each module's links under its label, the current page's marked; none marked
 * while the path isn't known. The label sits on the links' text edge (both
 * have 12 px of padding) and names its list for screen readers.
 */
function NavSections({ pathname }: { pathname: string | null }) {
  return (
    <div className="flex flex-col gap-4">
      {NAV_SECTIONS.map((section) => (
        <div key={section.id} className="flex flex-col gap-1.5">
          <p id={section.id} className="px-3 text-xs font-semibold tracking-[0.06em] text-text-muted uppercase">
            {section.label}
          </p>
          <ul aria-labelledby={section.id} className="flex flex-wrap gap-1 md:flex-col">
            {section.items.map(({ href, label }) => {
              const isActive = pathname !== null && isActivePath(pathname, href);
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={isActive ? "page" : undefined}
                    className={`block rounded-control px-3 py-2.5 ${
                      isActive
                        ? "bg-surface-active font-medium text-text"
                        : "text-text-muted hover:bg-surface-hover hover:text-text"
                    }`}
                  >
                    {label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
