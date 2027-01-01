"use client";

import { SectionTabs } from "@/components/ui/section-tabs";

const TABS = [
  { href: "/food", label: "Today" },
  { href: "/food/plan", label: "Plan" },
] as const;

/** Food's two pages: the day's checklist and the plan behind it. */
export function FoodTabs() {
  return <SectionTabs label="Food" tabs={TABS} />;
}
