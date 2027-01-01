import type { ReactNode } from "react";
import { FoodTabs } from "@/components/food/food-tabs";
import { PageHeader } from "@/components/page-header";

/** Food (docs/FITNESS-FOOD.md): the day's checklist and the plan behind it, as tabs. */
export default function FoodLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <PageHeader title="Food" meta="Fitness and Food" />
      <FoodTabs />
      {children}
    </>
  );
}
