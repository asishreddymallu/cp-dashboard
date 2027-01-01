"use client";

import { SectionTabs } from "@/components/ui/section-tabs";

const TABS = [
  { href: "/fitness", label: "Today" },
  { href: "/fitness/split", label: "Split" },
  { href: "/fitness/progress", label: "Progress" },
] as const;

/** Fitness's three pages: the day's workout, the split, and progress per lift. */
export function FitnessTabs() {
  return <SectionTabs label="Fitness" tabs={TABS} />;
}
