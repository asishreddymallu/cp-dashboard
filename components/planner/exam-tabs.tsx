"use client";

import { SectionTabs } from "@/components/ui/section-tabs";

const TABS = [
  { href: "/exams", label: "Exams" },
  { href: "/exams/marks", label: "Marks" },
  { href: "/exams/cgpa", label: "CGPA" },
] as const;

/** Exams, Marks and CGPA: the Exams module's three pages, the current one marked. */
export function ExamTabs() {
  return <SectionTabs label="Exams and grades" tabs={TABS} />;
}
