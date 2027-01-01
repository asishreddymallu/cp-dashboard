import type { ReactNode } from "react";
import { PageHeader } from "@/components/page-header";
import { ExamTabs } from "@/components/planner/exam-tabs";

/** The Exams module (docs/PLANNER.md): Exams, Marks and CGPA under one heading, as tabs. */
export default function ExamsLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <PageHeader title="Exams" meta="Planner" />
      <ExamTabs />
      {children}
    </>
  );
}
