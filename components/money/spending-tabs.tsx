"use client";

import { SectionTabs } from "@/components/ui/section-tabs";

const TABS = [
  { href: "/spending", label: "Year" },
  { href: "/spending/categories", label: "Categories" },
] as const;

/** Spending's pages: the year with its months, and your categories. A month's page sits under the year. */
export function SpendingTabs() {
  return <SectionTabs label="Spending" tabs={TABS} />;
}
