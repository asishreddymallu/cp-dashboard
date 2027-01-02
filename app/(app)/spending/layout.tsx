import type { ReactNode } from "react";
import { SpendingTabs } from "@/components/money/spending-tabs";
import { UndoBar } from "@/components/money/undo-bar";
import { PageHeader } from "@/components/page-header";

/** Spending (docs/MONEY.md): the year, its months and your categories, under one heading. */
export default function SpendingLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <PageHeader title="Spending" meta="Money" />
      <SpendingTabs />
      {children}
      <UndoBar />
    </>
  );
}
