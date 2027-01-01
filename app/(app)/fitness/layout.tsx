import type { ReactNode } from "react";
import { FitnessTabs } from "@/components/fitness/fitness-tabs";
import { PageHeader } from "@/components/page-header";

/** Fitness (docs/FITNESS-FOOD.md): Today, Split and Progress under one heading, as tabs. */
export default function FitnessLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <PageHeader title="Fitness" meta="Fitness and Food" />
      <FitnessTabs />
      {children}
    </>
  );
}
